"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { frasesParaVoz } from "./guiaModulos";

/**
 * Conversación manos libres con Denti: escucha → (procesa) → habla → vuelve a escuchar.
 * Usa las APIs de voz del navegador (Web Speech). En Chrome y Edge el reconocimiento
 * puede procesarse en servidores del proveedor del navegador; la interfaz lo advierte.
 */
export type EstadoVoz = "inactivo" | "escuchando" | "pensando" | "hablando" | "pausado";

type ResultadoReconocimiento = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type Reconocimiento = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((evento: { resultIndex: number; results: ArrayLike<ResultadoReconocimiento> }) => void) | null;
  onend: (() => void) | null; onerror: ((evento: { error?: string }) => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
type ConstructorReconocimiento = new () => Reconocimiento;

/**
 * Pide (o comprueba) el permiso del micrófono y explica la causa exacta si está bloqueado.
 * El flujo de audio solo se abre un instante para mostrar el aviso del navegador: no se graba nada.
 * Devuelve null si el micrófono está disponible.
 */
export async function asegurarMicrofono(errorReconocimiento?: string): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (!window.isSecureContext) return "El micrófono solo funciona en una conexión segura. Abre DentaIA desde http://localhost:3000 o desde una dirección https.";
  if (errorReconocimiento === "service-not-allowed" && !navigator.mediaDevices) return "Este navegador no ofrece reconocimiento de voz. Usa Chrome o Edge.";
  let estado: PermissionState | "desconocido" = "desconocido";
  try { estado = (await navigator.permissions.query({ name: "microphone" as PermissionName })).state; } catch { /* Safari antiguo */ }
  if (estado === "denied") return "El micrófono está bloqueado para este sitio. Pulsa el candado junto a la dirección, elige Micrófono → Permitir y recarga la página.";
  if (!navigator.mediaDevices?.getUserMedia) return null;
  try {
    const flujo = await navigator.mediaDevices.getUserMedia({ audio: true });
    flujo.getTracks().forEach(pista => pista.stop());
    if (errorReconocimiento === "service-not-allowed") return "El micrófono funciona, pero este navegador no ofrece reconocimiento de voz (pasa en Brave u Opera). Usa Chrome o Edge.";
    return null;
  } catch (error) {
    const nombre = error instanceof DOMException ? error.name : "";
    if (nombre === "NotFoundError" || nombre === "OverconstrainedError") return "No encuentro un micrófono conectado. Conéctalo y vuelve a intentarlo.";
    if (nombre === "NotReadableError") return "Otra aplicación está usando el micrófono. Ciérrala y vuelve a intentarlo.";
    return "Windows o el navegador bloquean el micrófono. Revisa Configuración → Privacidad y seguridad → Micrófono, permite el acceso a las aplicaciones de escritorio y luego el candado de esta página.";
  }
}

function constructorReconocimiento(): ConstructorReconocimiento | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: ConstructorReconocimiento; webkitSpeechRecognition?: ConstructorReconocimiento };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function elegirVozEspanol(): SpeechSynthesisVoice | null {
  const voces = window.speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith("es"));
  return voces.find(v => /^es[-_](pe|419|us|mx)/i.test(v.lang) && /natural|neural|online|premium|enhanced/i.test(v.name))
    ?? voces.find(v => /natural|neural|online|premium|enhanced/i.test(v.name))
    ?? voces.find(v => /^es[-_]pe/i.test(v.lang)) ?? voces.find(v => /^es[-_](419|mx|us)/i.test(v.lang)) ?? voces[0] ?? null;
}

const MAX_SILENCIOS = 2;

/** Lector externo opcional (voz natural). Devuelve "respaldo" para usar la voz del navegador. */
export type LectorVoz = { leer: (texto: string, firma?: string) => Promise<"fin" | "detenido" | "respaldo">; detener: () => void };

export function useVozDenti({ alEscucharFrase, lector }: { alEscucharFrase: (frase: string) => void; lector?: LectorVoz }) {
  const [estado, setEstado] = useState<EstadoVoz>("inactivo");
  const [parcial, setParcial] = useState("");
  const [error, setError] = useState("");
  const [soporte, setSoporte] = useState({ escuchar: false, hablar: false });
  const activo = useRef(false);
  const rec = useRef<Reconocimiento | null>(null);
  const turnoHabla = useRef(0);
  const silencios = useRef(0);
  const callback = useRef(alEscucharFrase);
  callback.current = alEscucharFrase;
  const lectorRef = useRef(lector);
  lectorRef.current = lector;
  const callarTodo = useCallback(() => { lectorRef.current?.detener(); window.speechSynthesis?.cancel(); }, []);

  useEffect(() => {
    setSoporte({ escuchar: Boolean(constructorReconocimiento()), hablar: "speechSynthesis" in window && "SpeechSynthesisUtterance" in window });
    // Algunas plataformas cargan las voces de forma diferida.
    window.speechSynthesis?.getVoices();
    return () => { activo.current = false; rec.current?.abort(); window.speechSynthesis?.cancel(); };
  }, []);

  const detenerReconocimiento = useCallback(() => {
    const actual = rec.current;
    rec.current = null;
    if (actual) { actual.onend = null; actual.onresult = null; actual.onerror = null; try { actual.abort(); } catch { /* ya detenido */ } }
  }, []);

  const escuchar = useCallback(() => {
    if (!activo.current) return;
    const Constructor = constructorReconocimiento();
    if (!Constructor) { setError("Tu navegador no permite hablar con Denti. Prueba con Chrome o Edge, o escribe tu pregunta."); setEstado("pausado"); return; }
    detenerReconocimiento();
    callarTodo();
    const instancia = new Constructor();
    instancia.lang = "es-PE";
    instancia.interimResults = true;
    instancia.continuous = false;
    instancia.maxAlternatives = 1;
    let final = "";
    instancia.onresult = evento => {
      let provisional = "";
      for (let i = evento.resultIndex; i < evento.results.length; i++) {
        const resultado = evento.results[i];
        const texto = resultado?.[0]?.transcript ?? "";
        if (resultado?.isFinal) final += texto; else provisional += texto;
      }
      setParcial((final + provisional).trim());
    };
    instancia.onerror = evento => {
      if (evento.error === "not-allowed" || evento.error === "service-not-allowed") {
        activo.current = false;
        setEstado("pausado");
        setError("Comprobando el micrófono…");
        void asegurarMicrofono(evento.error).then(motivo => setError(motivo ?? "Listo, ya tengo permiso. Toca «Hablar» para continuar."));
      } else if (evento.error === "audio-capture") {
        setError("No encuentro un micrófono conectado.");
        setEstado("pausado");
      }
    };
    instancia.onend = () => {
      if (rec.current !== instancia) return;
      rec.current = null;
      const frase = final.trim();
      if (frase) {
        silencios.current = 0;
        setEstado("pensando");
        callback.current(frase);
        return;
      }
      if (!activo.current) return;
      silencios.current += 1;
      // Tras varios silencios seguidos pausamos para no dejar el micrófono abierto.
      if (silencios.current > MAX_SILENCIOS) { setParcial(""); setEstado("pausado"); return; }
      escuchar();
    };
    rec.current = instancia;
    setParcial("");
    setError("");
    setEstado("escuchando");
    try { instancia.start(); } catch { rec.current = null; setEstado("pausado"); }
  }, [detenerReconocimiento, callarTodo]);

  /** Lee un texto en voz alta, frase por frase; al terminar vuelve a escuchar si la conversación sigue. */
  const hablar = useCallback((texto: string, { luegoEscuchar = true, firma }: { luegoEscuchar?: boolean; firma?: string } = {}) => {
    detenerReconocimiento();
    const turno = ++turnoHabla.current;
    const continuar = () => {
      if (turno !== turnoHabla.current) return;
      if (activo.current && luegoEscuchar) { silencios.current = 0; escuchar(); }
      else setEstado(activo.current ? "pausado" : "inactivo");
    };
    const externo = lectorRef.current;
    if (externo) {
      // Voz natural primero; si no es posible, se usa la voz del navegador.
      setEstado("hablando");
      setParcial("");
      void externo.leer(texto, firma).then(fin => {
        if (turno !== turnoHabla.current) return;
        if (fin === "fin") continuar();
        else if (fin === "respaldo") hablarNavegador(texto, turno, continuar);
        else setEstado(activo.current ? "pausado" : "inactivo");
      });
      return;
    }
    hablarNavegador(texto, turno, continuar);
  }, [detenerReconocimiento, escuchar]);

  const hablarNavegador = (texto: string, turno: number, continuar: () => void) => {
    if (!("speechSynthesis" in window)) { continuar(); return; }
    const sintetizador = window.speechSynthesis;
    sintetizador.cancel();
    const frases = frasesParaVoz(texto);
    if (!frases.length) { continuar(); return; }
    const voz = elegirVozEspanol();
    setEstado("hablando");
    setParcial("");
    frases.forEach((frase, i) => {
      const locucion = new SpeechSynthesisUtterance(frase);
      locucion.voice = voz;
      locucion.lang = voz?.lang ?? "es-PE";
      locucion.rate = 1;
      locucion.pitch = 1.05;
      if (i === frases.length - 1) {
        // Respaldo: algunos navegadores no disparan onend; estimamos la duración.
        let hecho = false;
        const terminar = () => { if (!hecho) { hecho = true; continuar(); } };
        locucion.onend = terminar;
        locucion.onerror = terminar;
        const estimado = textoDuracion(frases.join(" "));
        const revisar = () => {
          if (hecho || turno !== turnoHabla.current) return;
          if (!sintetizador.speaking) terminar(); else window.setTimeout(revisar, 600);
        };
        window.setTimeout(revisar, estimado);
      }
      sintetizador.speak(locucion);
    });
  };

  const iniciar = useCallback(() => { activo.current = true; silencios.current = 0; setError(""); }, []);
  const detener = useCallback(() => {
    activo.current = false;
    turnoHabla.current += 1;
    detenerReconocimiento();
    callarTodo();
    setParcial("");
    setEstado("inactivo");
  }, [detenerReconocimiento, callarTodo]);
  /** Interrumpe a Denti mientras habla y pasa a escuchar (o reanuda tras una pausa). */
  const tomarTurno = useCallback(() => {
    activo.current = true; turnoHabla.current += 1; callarTodo(); silencios.current = 0;
    // Si hubo un error de permiso, se vuelve a pedir explícitamente antes de escuchar.
    if (!error) { escuchar(); return; }
    setError("Comprobando el micrófono…");
    void asegurarMicrofono().then(motivo => {
      if (motivo) { activo.current = false; setError(motivo); setEstado("pausado"); }
      else { setError(""); escuchar(); }
    });
  }, [escuchar, callarTodo, error]);
  const pausar = useCallback(() => { turnoHabla.current += 1; detenerReconocimiento(); callarTodo(); setParcial(""); setEstado("pausado"); }, [detenerReconocimiento, callarTodo]);
  const marcarPensando = useCallback(() => setEstado("pensando"), []);

  return { estado, parcial, error, soporte, activo, iniciar, detener, hablar, escuchar, tomarTurno, pausar, marcarPensando };
}

function textoDuracion(texto: string) {
  // ~14 caracteres por segundo a velocidad normal, más un margen.
  return Math.min(60_000, Math.round(texto.length / 14 * 1000) + 2500);
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { crearReproductor, type ReproductorAudio } from "@/lib/voz/reproductorAudio";
import { crearClienteVozNatural, type ClienteVozNatural, type MotivoRespaldo } from "@/lib/voz/vozNaturalCliente";
import { frasesParaVoz } from "./guiaModulos";
import { elegirVozEspanol } from "./useVozDenti";

/**
 * Lectura en voz alta de las respuestas de Denti.
 * Orden de preferencia: voz natural (ElevenLabs, si el paciente la activó) → voz del navegador → solo texto.
 * Un único audio a la vez: cada lectura nueva detiene la anterior.
 */
export type FaseLectura = "inactivo" | "generando" | "reproduciendo" | "pausado";
export type FinLectura = "fin" | "detenido" | "respaldo";

const AVISOS: Partial<Record<MotivoRespaldo, string>> = {
  cuota: "La voz natural alcanzó su límite de uso. Seguiré con la voz del navegador.",
  limite: "Usaste mucho la voz natural en poco tiempo. Por ahora uso la voz del navegador.",
  no_disponible: "La voz natural no está disponible ahora. Uso la voz del navegador.",
  proveedor: "No pude generar la voz natural. Uso la voz del navegador.",
  red: "No pude conectar con la voz natural. Uso la voz del navegador.",
  contenido_no_apto: "Esta respuesta se lee con la voz del navegador para proteger tus datos.",
};

export function useLecturaDenti({ vozNatural }: { vozNatural: boolean }) {
  const [leyendo, setLeyendo] = useState<number | null>(null);
  const [fase, setFase] = useState<FaseLectura>("inactivo");
  const [proveedor, setProveedor] = useState<"natural" | "navegador" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [servicio, setServicio] = useState<"desconocido" | "disponible" | "no_disponible">("desconocido");
  const turno = useRef(0);
  const reproductor = useRef<ReproductorAudio | null>(null);
  const cliente = useRef<ClienteVozNatural | null>(null);
  const natural = useRef(vozNatural);
  natural.current = vozNatural;

  const obtenerCliente = () => cliente.current ??= crearClienteVozNatural({
    obtenerToken: async () => (await getSupabaseBrowserClient().auth.getSession()).data.session?.access_token ?? null,
  });
  const obtenerReproductor = () => reproductor.current ??= crearReproductor();

  const terminarSi = (t: number) => {
    if (t !== turno.current) return;
    setLeyendo(null); setFase("inactivo"); setProveedor(null);
  };

  const detener = useCallback(() => {
    turno.current += 1;
    reproductor.current?.detener();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    setLeyendo(null); setFase("inactivo"); setProveedor(null);
  }, []);

  /** Reproduce solo con voz natural. Devuelve "respaldo" si debe usarse otra voz. */
  const leerNatural = useCallback(async (texto: string, firma?: string): Promise<FinLectura> => {
    if (!natural.current) return "respaldo";
    const t = ++turno.current;
    reproductor.current?.detener();
    window.speechSynthesis?.cancel();
    setFase("generando");
    const resultado = await obtenerCliente().obtener(texto, firma);
    if (t !== turno.current) return "detenido";
    if (resultado.tipo === "respaldo") {
      const mensaje = AVISOS[resultado.motivo];
      if (mensaje) setAviso(mensaje);
      if (resultado.motivo === "cuota" || resultado.motivo === "no_disponible") setServicio("no_disponible");
      setFase("inactivo");
      return "respaldo";
    }
    setServicio("disponible");
    setProveedor("natural");
    setFase("reproduciendo");
    const fin = await obtenerReproductor().reproducir(resultado.url);
    if (fin === "error") { if (t === turno.current) setFase("inactivo"); return "respaldo"; }
    terminarSi(t);
    return fin;
  }, []);

  /** Voz del navegador, frase por frase. Resuelve al terminar o al detenerse. */
  const leerNavegador = useCallback((texto: string, t: number): Promise<FinLectura> => new Promise(resolver => {
    const sintetizador = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
    const frases = frasesParaVoz(texto);
    if (!sintetizador || typeof SpeechSynthesisUtterance === "undefined" || !frases.length) {
      if (!sintetizador) setAviso("Tu navegador no puede leer en voz alta. La respuesta sigue disponible en texto.");
      terminarSi(t);
      resolver("respaldo");
      return;
    }
    sintetizador.cancel();
    const voz = elegirVozEspanol();
    setProveedor("navegador");
    setFase("reproduciendo");
    frases.forEach((frase, i) => {
      const locucion = new SpeechSynthesisUtterance(frase);
      locucion.voice = voz;
      locucion.lang = voz?.lang ?? "es-PE";
      locucion.rate = 0.98;
      if (i === frases.length - 1) {
        locucion.onend = locucion.onerror = () => { const vigente = t === turno.current; terminarSi(t); resolver(vigente ? "fin" : "detenido"); };
      }
      sintetizador.speak(locucion);
    });
  }), []);

  /** Lee una respuesta concreta del chat (botón de altavoz o lectura automática). */
  const leer = useCallback(async (id: number, texto: string, firma?: string) => {
    detener();
    setLeyendo(id);
    const resultado = await leerNatural(texto, firma);
    if (resultado !== "respaldo") return;
    const t = turno.current;
    setLeyendo(id);
    await leerNavegador(texto, t);
  }, [detener, leerNatural, leerNavegador]);

  const pausar = useCallback(() => {
    if (fase !== "reproduciendo") return;
    if (proveedor === "natural") reproductor.current?.pausar(); else window.speechSynthesis?.pause();
    setFase("pausado");
  }, [fase, proveedor]);

  const reanudar = useCallback(() => {
    if (fase !== "pausado") return;
    if (proveedor === "natural") reproductor.current?.reanudar(); else window.speechSynthesis?.resume();
    setFase("reproduciendo");
  }, [fase, proveedor]);

  /** Comprueba (una vez por sesión) si el servidor ofrece voz natural. */
  const comprobar = useCallback(async () => {
    const ok = await obtenerCliente().disponible();
    setServicio(ok ? "disponible" : "no_disponible");
    return ok;
  }, []);

  const liberar = useCallback(() => {
    detener();
    reproductor.current?.liberar();
    reproductor.current = null;
    cliente.current?.liberar();
  }, [detener]);

  // Al desactivar la voz natural se corta cualquier audio en curso.
  useEffect(() => { if (!vozNatural && proveedor === "natural") detener(); }, [vozNatural, proveedor, detener]);
  useEffect(() => liberar, [liberar]);

  return { leyendo, fase, proveedor, aviso, servicio, leer, leerNatural, pausar, reanudar, detener, liberar, comprobar, avisar: setAviso, limpiarAviso: () => setAviso(null) };
}

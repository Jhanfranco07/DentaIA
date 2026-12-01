"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent as TecladoReact, type ReactNode, type CSSProperties } from "react";
import { leerRutinaDelDia, type EstadoDiaRutina } from "@/features/rutinas/datos";
import { fechaHoyLima } from "@/features/rutinas/modelo";
import { avisoRutinaDenti, saludoDenti, type AvisoDenti } from "./avisos";
import { consultaProgresoRutina, explicarProgresoRutina } from "./progresoRutina";
import { GUIAS_BUCALES } from "@/features/buenas-practicas/contenido";
import { claveVentanaAviso, leerHorarioAvisos, leerPreferenciaAvisos, momentoAviso } from "@/features/rutinas/configuracionAvisos";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { Icono, type NombreIcono } from "@/components/Identidad";
import {
  atajosParaRuta, detectarDestinoDenti, responderOrientacion, seccionDenti,
  type AtajoDenti, type DestinoDenti, type ObservacionAsistente, type RespuestaAsistente,
} from "./motor";
import styles from "./asistente.module.css";
import MascotaDenti, { type EstadoMascota } from "./MascotaDenti";
import { desbloquearAudioDenti } from "@/lib/voz/nivelVoz";
import { EVENTO_ABRIR_DENTI } from "./eventos";
import { AYUDA_VOZ, FRASES_DENTI, explicarModulo, frasePuedoLlevarte, fraseTeLlevo, guiaParaRuta, interpretarComandoDenti, presentarModulo, saludoConversacion, type GuiaModulo } from "./guiaModulos";
import { useVozDenti, type EstadoVoz } from "./useVozDenti";
import { useLecturaDenti } from "./useLecturaDenti";

type Progreso = { hechas: number; total: number; siguiente: string | null };
type Mensaje = {
  id: number; pregunta?: string; respuesta: RespuestaAsistente; origen?: "llm" | "guiado" | "seguridad";
  intentoIA?: boolean; destino?: DestinoDenti; pendiente?: boolean; progreso?: Progreso;
  /** Firma del servidor que autoriza leer esta respuesta con voz natural. */
  firmaVoz?: string;
};
type Precio = { id: string; dentista: string; nombre: string; profesional: string; distrito: string; especialidad: string; demo: boolean; monto: number | null; moneda: string; slug: string };
type Fila = { id: string; name: string; price_amount: number | null; currency_code: string; dentist_id: string;
  dentists: { name: string; district: string; specialty: string; is_demo: boolean; is_active: boolean; slug: string } | null };

type Reconocimiento = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((evento: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null; start: () => void; stop: () => void;
};
type ConstructorReconocimiento = new () => Reconocimiento;

const SALUDO: RespuestaAsistente = {
  texto: FRASES_DENTI.saludo,
  guias: [], especialidad: null, alerta: false, enlaces: [],
};
const MAX_MENSAJES = 20;
const filtrar = (texto: string) => texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const esPreguntaAbierta = (texto: string) => /^\W*(?:como|que|por que|cual|cuando|cuanto|donde|puedo|debo|es normal)\b/.test(filtrar(texto));
const claveConversacion = (id: string) => `dentaia:denti:conversacion:${id}`;
const CLAVE_VOZ = "dentaia:denti:modo-voz";
const CLAVE_LLEGADA = "dentaia:denti:llegada";
const clavePresentado = (href: string) => `dentaia:denti:presentado:${href}`;
const claveVozNatural = (id: string) => `dentaia:denti:voz-natural:${id}`;
const claveAutoLeer = (id: string) => `dentaia:denti:auto-leer:${id}`;
const ETIQUETA_VOZ: Record<EstadoVoz, string> = {
  inactivo: "Toca para hablar", escuchando: "Te escucho…", pensando: "Pensando…",
  hablando: "Denti está hablando", pausado: "En pausa",
};
const MASCOTA_POR_VOZ: Record<EstadoVoz, EstadoMascota> = {
  inactivo: "reposo", escuchando: "escuchando", pensando: "pensando", hablando: "hablando", pausado: "reposo",
};
/** Subtítulo breve de lo que Denti está diciendo, para la tarjeta flotante. */
const subtitular = (texto: string) => {
  const limpio = texto.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  return limpio.length > 150 ? `${limpio.slice(0, limpio.lastIndexOf(" ", 147))}…` : limpio;
};
const leerSesion = (clave: string) => { try { return window.sessionStorage.getItem(clave); } catch { return null; } };
const guardarSesion = (clave: string, valor: string | null) => {
  try { if (valor === null) window.sessionStorage.removeItem(clave); else window.sessionStorage.setItem(clave, valor); } catch { /* opcional */ }
};
const ICONOS_ATAJO: Record<AtajoDenti["icono"], NombreIcono> = {
  rutina: "reloj-lista", foto: "camara", guia: "escudo", duda: "destello", precio: "usuarios", resultado: "reporte",
};

function progresoDesde(estado: EstadoDiaRutina): Progreso | undefined {
  if (!estado.plan || !estado.actividades.length) return undefined;
  const pendientes = estado.actividades.filter(a => !estado.completadas.includes(a.id));
  return { hechas: estado.actividades.length - pendientes.length, total: estado.actividades.length, siguiente: pendientes[0]?.title ?? null };
}

/** Lee la conversación de esta pestaña; si el formato no es el esperado, se descarta. */
function leerConversacion(id: string): Mensaje[] | null {
  try {
    const crudo = window.sessionStorage.getItem(claveConversacion(id));
    if (!crudo) return null;
    const datos: unknown = JSON.parse(crudo);
    if (!Array.isArray(datos)) return null;
    const validos = datos.filter((m): m is Mensaje => !!m && typeof m === "object" && typeof (m as Mensaje).id === "number"
      && typeof (m as Mensaje).respuesta?.texto === "string" && Array.isArray((m as Mensaje).respuesta?.guias)
      && Array.isArray((m as Mensaje).respuesta?.enlaces) && !(m as Mensaje).pendiente);
    return validos.length ? validos.slice(-MAX_MENSAJES) : null;
  } catch { return null; }
}

/** Convierte texto plano en párrafos y listas sin interpretar HTML. */
function TextoRespuesta({ texto }: { texto: string }) {
  const lineas = texto.replace(/\s+(?=\d[.)]\s)/g, "\n").split("\n").map(l => l.trim()).filter(Boolean);
  const bloques: ReactNode[] = [];
  let lista: { tipo: "ol" | "ul"; items: string[] } | null = null;
  const negrita = (linea: string) => linea.split(/\*\*(.+?)\*\*/g).map((parte, i) => i % 2 ? <strong key={i}>{parte}</strong> : <Fragment key={i}>{parte}</Fragment>);
  const cerrar = () => {
    if (!lista) return;
    const items = lista.items.map((item, i) => <li key={i}>{negrita(item)}</li>);
    bloques.push(lista.tipo === "ol" ? <ol key={bloques.length}>{items}</ol> : <ul key={bloques.length}>{items}</ul>);
    lista = null;
  };
  for (const linea of lineas) {
    const numerada = linea.match(/^\d[.)]\s+(.*)$/);
    const vineta = linea.match(/^[-•*]\s+(.*)$/);
    const tipo = numerada ? "ol" : vineta ? "ul" : null;
    if (tipo) {
      if (lista && lista.tipo !== tipo) cerrar();
      lista ??= { tipo, items: [] };
      lista.items.push((numerada ?? vineta)![1]);
    } else { cerrar(); bloques.push(<p key={bloques.length}>{negrita(linea)}</p>); }
  }
  cerrar();
  return <div className={styles.texto}>{bloques}</div>;
}

export default function AsistentePaciente({ nombre = "" }: { nombre?: string }) {
  const ruta = usePathname();
  const router = useRouter();
  const [modoVoz, setModoVoz] = useState(false);
  const [identidadLista, setIdentidadLista] = useState(false);
  const [pista, setPista] = useState<GuiaModulo | null>(null);
  const modoVozRef = useRef(false);
  const oferta = useRef<GuiaModulo | null>(null);
  const ultimoHablado = useRef(0);
  const procesarRef = useRef<(frase: string, porVoz: boolean) => void>(() => {});
  const [vozNatural, setVozNatural] = useState(false);
  const [autoLeer, setAutoLeer] = useState(false);
  const [confirmandoVoz, setConfirmandoVoz] = useState(false);
  const lectura = useLecturaDenti({ vozNatural });
  const ultimoAutoLeido = useRef(0);
  const [anchoActivador, setAnchoActivador] = useState(0);
  const voz = useVozDenti({
    alEscucharFrase: frase => procesarRef.current(frase, true),
    lector: { leer: lectura.leerNatural, detener: lectura.detener },
  });
  const [abierto, setAbierto] = useState(false);
  const [ampliado, setAmpliado] = useState(false);
  const [texto, setTexto] = useState("");
  const [usarIA, setUsarIA] = useState(false);
  const [confirmandoIA, setConfirmandoIA] = useState(false);
  const [usuarioIA, setUsuarioIA] = useState<string | null>(null);
  const [aviso, setAviso] = useState<AvisoDenti | null>(null);
  const [pensando, setPensando] = useState(false);
  const [sinLeer, setSinLeer] = useState(false);
  const [copiado, setCopiado] = useState<number | null>(null);
  const [vozDisponible, setVozDisponible] = useState(false);
  const [dictadoDisponible, setDictadoDisponible] = useState(false);
  const [dictando, setDictando] = useState(false);
  const [mensajes, setMensajes] = useState<Mensaje[]>([{ id: 0, respuesta: SALUDO }]);
  const [observacion, setObservacion] = useState<ObservacionAsistente | null>(null);
  const [precios, setPrecios] = useState<Precio[]>([]);
  const [preciosEstado, setPreciosEstado] = useState<"inicial" | "cargando" | "listo" | "error">("inicial");
  const cuerpo = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLTextAreaElement>(null);
  const activador = useRef<HTMLButtonElement>(null);
  const contador = useRef(1);
  const consultaActual = useRef(0);
  const consultasRutina = useRef(0);
  const identidadMensajes = useRef<string | null>(null);
  const abiertoRef = useRef(false);
  const reconocimiento = useRef<Reconocimiento | null>(null);
  const enviarRef = useRef<(pregunta: string) => Promise<void>>(async () => {});
  const primerNombre = nombre.trim().split(/\s+/)[0] ?? "";
  abiertoRef.current = abierto;

  useEffect(() => {
    setVozDisponible("speechSynthesis" in window && "SpeechSynthesisUtterance" in window);
    const w = window as unknown as { SpeechRecognition?: ConstructorReconocimiento; webkitSpeechRecognition?: ConstructorReconocimiento };
    setDictadoDisponible(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    return () => { window.speechSynthesis?.cancel(); reconocimiento.current?.stop(); };
  }, []);

  useEffect(() => {
    let activo = true;
    const cliente = getSupabaseBrowserClient();
    async function recuperarConsentimiento() {
      try {
        const { data } = await cliente.auth.getUser();
        if (!activo) return;
        const id = data.user?.id ?? null;
        if (identidadMensajes.current !== id) {
          lectura.liberar();
          identidadMensajes.current = id;
          consultasRutina.current += 1;
          consultaActual.current += 1;
          setPensando(false);
          const guardada = id ? leerConversacion(id) : null;
          if (guardada) contador.current = Math.max(contador.current, ...guardada.map(m => m.id)) + 1;
          setMensajes(guardada ?? [{ id: contador.current++, respuesta: SALUDO }]);
          setObservacion(null);
          setPrecios([]);
          setPreciosEstado("inicial");
        }
        setUsuarioIA(id);
        setIdentidadLista(true);
        setAviso(null);
        setUsarIA(id ? window.localStorage.getItem(`dentaia:denti:ia-consent:${id}`) === "true" : false);
        setVozNatural(id ? window.localStorage.getItem(claveVozNatural(id)) === "true" : false);
        setAutoLeer(id ? window.localStorage.getItem(claveAutoLeer(id)) === "true" : false);
      } catch { if (activo) { setUsuarioIA(null); setUsarIA(false); setVozNatural(false); setAutoLeer(false); } }
    }
    void recuperarConsentimiento();
    const { data: escucha } = cliente.auth.onAuthStateChange(() => { void recuperarConsentimiento(); });
    return () => { activo = false; escucha.subscription.unsubscribe(); };
  }, []);

  // La conversación se conserva solo en esta pestaña y para la misma cuenta.
  useEffect(() => {
    const id = identidadMensajes.current;
    if (!id || id !== usuarioIA) return;
    try {
      const estables = mensajes.filter(m => !m.pendiente);
      if (estables.length <= 1 && !estables[0]?.pregunta) window.sessionStorage.removeItem(claveConversacion(id));
      else window.sessionStorage.setItem(claveConversacion(id), JSON.stringify(estables.slice(-MAX_MENSAJES)));
    } catch { /* Almacenamiento opcional. */ }
  }, [mensajes, usuarioIA]);

  useEffect(() => {
    let vigente = true;
    const cargarAviso = async () => {
      if (abierto) return;
      try {
        const cliente = getSupabaseBrowserClient();
        const { data } = await cliente.auth.getUser();
        if (!vigente || !data.user) return;
        if (!leerPreferenciaAvisos(data.user.id)) { setAviso(null); return; }
        const fecha = fechaHoyLima();
        const ahoraLima = new Intl.DateTimeFormat("en-GB", {
          hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Lima",
        }).format(new Date());
        const hora = Number(ahoraLima.slice(0, 2));
        const horario = leerHorarioAvisos(data.user.id);
        const momento = momentoAviso(ahoraLima, horario);
        let estado = null;
        try { estado = await leerRutinaDelDia(cliente, data.user.id, fecha); }
        catch { /* No mostramos progreso sin datos verificados. */ }
        if (!vigente) return;
        const siguiente = avisoRutinaDenti(hora, fecha, estado);
        const completada = Boolean(estado?.plan && estado.actividades.length > 0
          && estado.actividades.every(a => estado?.completadas.includes(a.id)));
        // Sin actividades, el saludo puede mostrarse una vez al día.
        // Con actividades pendientes, respetamos los horarios configurados.
        if (estado?.plan && estado.actividades.length > 0 && !completada && !momento) return;
        const claveLocal = estado?.plan && estado.actividades.length > 0
          ? claveVentanaAviso(fecha, horario, momento ?? "fin", completada)
          : "saludo:" + fecha;
        const clave = "denti:aviso:" + data.user.id + ":" + claveLocal;
        if (window.sessionStorage.getItem(clave) === "visto") return;
        window.sessionStorage.setItem(clave, "visto");
        setAviso(siguiente);
      } catch { /* Nunca mostramos datos de otro usuario. */ }
    };
    void cargarAviso();
    const alVolver = () => { if (document.visibilityState === "visible") void cargarAviso(); };
    window.addEventListener("focus", alVolver);
    window.addEventListener("dentaia:preferencia-avisos", alVolver);
    window.addEventListener("dentaia:rutina-actualizada", alVolver);
    const intervalo = window.setInterval(alVolver, 60_000);
    return () => { vigente = false; window.removeEventListener("focus", alVolver); window.removeEventListener("dentaia:preferencia-avisos", alVolver); window.removeEventListener("dentaia:rutina-actualizada", alVolver); window.clearInterval(intervalo); };
  }, [abierto]);

  function configurarIA(activar: boolean) {
    if (usuarioIA) {
      if (activar) window.localStorage.setItem(`dentaia:denti:ia-consent:${usuarioIA}`, "true");
      else window.localStorage.removeItem(`dentaia:denti:ia-consent:${usuarioIA}`);
    }
    setUsarIA(activar && !!usuarioIA);
    setConfirmandoIA(false);
    entrada.current?.focus();
  }

  useEffect(() => {
    const recibir = (evento: Event) => {
      const detalle = (evento as CustomEvent<ObservacionAsistente>).detail;
      if (!detalle || typeof detalle.evaluable !== "boolean"
        || ![detalle.variacionesColor, detalle.posiblesAusencias, detalle.posiblesApiñamientos].every(n => Number.isInteger(n) && n >= 0 && n <= 30)) return;
      setObservacion(detalle);
      setAbierto(true);
      setMensajes(prev => [...prev.slice(-(MAX_MENSAJES - 1)), { id: contador.current++, pregunta: "Orientarme con el resultado que acabo de compartir",
        respuesta: responderOrientacion("mis resultados de la evaluación", detalle) }]);
    };
    const abrir = (evento: Event) => {
      const pregunta = (evento as CustomEvent<{ pregunta?: unknown } | null>).detail?.pregunta;
      setAviso(null);
      setAbierto(true);
      if (typeof pregunta === "string" && pregunta.trim()) window.setTimeout(() => { procesarRef.current(pregunta, false); }, 0);
    };
    window.addEventListener("dentaia:asistente-resultado", recibir);
    window.addEventListener(EVENTO_ABRIR_DENTI, abrir);
    return () => { window.removeEventListener("dentaia:asistente-resultado", recibir); window.removeEventListener(EVENTO_ABRIR_DENTI, abrir); };
  }, []);

  useEffect(() => {
    if (!abierto) return;
    setSinLeer(false);
    if (!modoVozRef.current) entrada.current?.focus();
  }, [abierto]);
  useEffect(() => {
    if (abierto) cuerpo.current?.scrollTo({ top: cuerpo.current.scrollHeight, behavior: "smooth" });
  }, [abierto, mensajes, preciosEstado]);
  // La confirmación aparece justo bajo su botón: enfocamos «Aceptar» para decidir con teclado.
  useEffect(() => {
    if (!confirmandoVoz && !confirmandoIA) return;
    const id = confirmandoVoz ? "#denti-consentimiento-voz" : "#denti-consentimiento";
    document.querySelector<HTMLButtonElement>(`${id} button`)?.focus({ preventScroll: true });
  }, [confirmandoVoz, confirmandoIA]);
  useEffect(() => {
    const campo = entrada.current;
    if (!campo) return;
    campo.style.height = "auto";
    campo.style.height = `${Math.min(campo.scrollHeight, 120)}px`;
  }, [texto, abierto]);

  async function consultarPrecios() {
    const secuencia = ++consultaActual.current;
    setPreciosEstado("cargando");
    try {
      const { data, error } = await getSupabaseBrowserClient().from("dentist_services")
        .select("id,name,price_amount,currency_code,dentist_id,dentists!inner(name,district,specialty,is_demo,is_active,slug)")
        .eq("is_active", true).eq("dentists.is_active", true).order("name").limit(60);
      if (error) throw error;
      if (secuencia !== consultaActual.current) return;
      const filas = (data ?? []) as unknown as Fila[];
      setPrecios(filas.filter(f => f.dentists?.is_active).map(f => ({
        id: f.id, dentista: f.dentist_id, nombre: f.name, profesional: f.dentists!.name, distrito: f.dentists!.district,
        especialidad: f.dentists!.specialty, demo: f.dentists!.is_demo, monto: f.price_amount,
        moneda: f.currency_code, slug: f.dentists!.slug,
      })));
      setPreciosEstado("listo");
    } catch {
      if (secuencia === consultaActual.current) setPreciosEstado("error");
    }
  }

  async function enviar(pregunta: string) {
    const limpia = pregunta.trim().slice(0, 500);
    if (!limpia || pensando) return;
    reconocimiento.current?.stop();
    setConfirmandoIA(false);
    if (consultaProgresoRutina(limpia)) {
      const id = contador.current++;
      const solicitud = ++consultasRutina.current;
      const enlaces = [{ href: "/paciente/rutinas", etiqueta: "Abrir Mis rutinas" }];
      const sugerencias = ["¿Cuánto tiempo debo cepillarme?", "¿Cómo uso el hilo dental?"];
      setTexto("");
      setMensajes(prev => [...prev.slice(-(MAX_MENSAJES - 1)), {
        id, pregunta: limpia, pendiente: true, origen: "guiado",
        respuesta: { texto: "Consultando tus actividades registradas…", guias: [], enlaces: [], especialidad: null, alerta: false },
      }]);
      setPensando(true);
      try {
        const cliente = getSupabaseBrowserClient();
        const { data, error } = await cliente.auth.getUser();
        if (error || !data.user) throw new Error("SESION_INVALIDA");
        const estado = await leerRutinaDelDia(cliente, data.user.id, fechaHoyLima());
        if (solicitud !== consultasRutina.current || identidadMensajes.current !== data.user.id) return;
        setMensajes(prev => prev.map(m => m.id === id ? {
          ...m, pendiente: false, progreso: progresoDesde(estado),
          respuesta: { texto: explicarProgresoRutina(estado), guias: [], enlaces, especialidad: null, alerta: false, sugerencias },
        } : m));
      } catch {
        if (solicitud !== consultasRutina.current) return;
        setMensajes(prev => prev.map(m => m.id === id ? {
          ...m, pendiente: false,
          respuesta: {
            texto: FRASES_DENTI.errorRutina,
            guias: [], enlaces, especialidad: null, alerta: false,
          },
        } : m));
      } finally {
        if (solicitud === consultasRutina.current) setPensando(false);
        if (!abiertoRef.current && !modoVozRef.current) setSinLeer(true);
      }
      return;
    }
    const destino = detectarDestinoDenti(limpia);
    const orientacion = responderOrientacion(limpia, observacion);
    // Las guías y las preguntas abiertas se responden aquí mismo; el destino queda como acción opcional.
    // Solo una intención clara de navegar ("quiero preparar una foto") se plantea como pregunta.
    const soloNavegar = destino?.tipo === "modulo" && !esPreguntaAbierta(limpia);
    const respuesta: RespuestaAsistente = soloNavegar && destino
      ? { texto: frasePuedoLlevarte(destino.titulo), guias: [], enlaces: [], especialidad: null, alerta: false }
      : { ...orientacion, enlaces: destino ? orientacion.enlaces.filter(e => e.href.split("?")[0] !== destino.href.split("?")[0]) : orientacion.enlaces };
    const id = contador.current++;
    const historial = mensajes.filter(m => m.pregunta && !m.pendiente).slice(-3).flatMap(m => [
      { rol: "usuario" as const, texto: m.pregunta ?? "" },
      { rol: "asistente" as const, texto: m.respuesta.texto.slice(0, 800) },
    ]);
    const consultarIA = usarIA && !respuesta.alerta && !soloNavegar;
    // La respuesta de emergencia es inmediata y determinista. Para las consultas
    // con IA no mostramos una respuesta genérica y luego la reemplazamos.
    const temporal = consultarIA ? { ...respuesta, texto: "", guias: [], enlaces: [], sugerencias: [] } : respuesta;
    setMensajes(prev => [...prev.slice(-(MAX_MENSAJES - 1)), {
      id, pregunta: limpia, respuesta: temporal, origen: consultarIA ? undefined : "guiado",
      intentoIA: consultarIA, destino: destino ?? undefined, pendiente: consultarIA,
    }]);
    setTexto("");
    if (respuesta.especialidad && /precio|costo|tarifa|cuanto|odontologo|dentista|profesional|limpieza|ortodoncia/.test(filtrar(limpia))) {
      void consultarPrecios();
    }
    if (!consultarIA) return;
    const identidadSolicitud = identidadMensajes.current;
    setPensando(true);
    const actualizar = (textoFinal: string, origen: Mensaje["origen"], firmaVoz?: string) => {
      if (identidadMensajes.current !== identidadSolicitud) return;
      setMensajes(prev => prev.map(m => m.id === id
        ? { ...m, pendiente: false, respuesta: { ...respuesta, texto: textoFinal }, origen, firmaVoz } : m));
      if (!abiertoRef.current) setSinLeer(true);
    };
    try {
      const { data, error } = await getSupabaseBrowserClient().auth.getSession();
      if (error || !data.session) {
        actualizar(respuesta.texto, "guiado");
        return;
      }
      const res = await fetch("/api/asistente/chat", {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
        body: JSON.stringify({ pregunta: limpia, historial, observacion, seccion: seccionDenti(ruta) }),
        signal: AbortSignal.timeout(16000),
      });
      if (!res.ok) {
        actualizar(respuesta.texto, "guiado");
        return;
      }
      const body: { texto?: unknown; origen?: unknown; firmaVoz?: unknown } = await res.json();
      if (typeof body.texto === "string" && body.texto.length > 0 && body.texto.length <= 1200
        && ["llm", "guiado", "seguridad"].includes(String(body.origen))) {
        const firmaVoz = typeof body.firmaVoz === "string" && body.firmaVoz.length <= 200 ? body.firmaVoz : undefined;
        actualizar(body.texto, body.origen as Mensaje["origen"], firmaVoz);
      } else {
        actualizar(respuesta.texto, "guiado");
      }
    } catch {
      // Si el modelo, la red o la cuota fallan, el usuario recibe orientación
      // educativa local. Nunca presentamos esa respuesta como generada por IA.
      actualizar(respuesta.texto, "guiado");
    } finally {
      if (identidadMensajes.current === identidadSolicitud) setPensando(false);
    }
  }
  enviarRef.current = enviar;

  /** Respuesta local inmediata (sin IA): explicaciones de módulo, ayuda y confirmaciones. */
  function agregarLocal(pregunta: string | undefined, contenido: string, extra: Partial<RespuestaAsistente> = {}) {
    setMensajes(prev => [...prev.slice(-(MAX_MENSAJES - 1)), {
      id: contador.current++, pregunta, origen: "guiado",
      respuesta: { texto: contenido, guias: [], enlaces: [], especialidad: null, alerta: false, ...extra },
    }]);
    setTexto("");
    if (!abiertoRef.current) setSinLeer(true);
  }

  function irA(href: string, titulo: string, pregunta: string) {
    agregarLocal(pregunta, fraseTeLlevo(titulo));
    guardarSesion(CLAVE_LLEGADA, href.split("?")[0]);
    router.push(href);
  }

  function navegarA(guia: GuiaModulo, pregunta: string) {
    if (guiaParaRuta(ruta)?.href === guia.href) {
      oferta.current = guia;
      agregarLocal(pregunta, presentarModulo(guia), { sugerencias: guia.sugerencias });
      return;
    }
    irA(guia.href, guia.titulo, pregunta);
  }

  /** Punto de entrada único para lo que el paciente dice, escribe o elige en un atajo. */
  function procesarEntrada(frase: string, porVoz: boolean) {
    const limpia = frase.trim().slice(0, 500);
    if (!limpia) { if (porVoz) voz.escuchar(); return; }
    if (pensando) { if (porVoz) voz.hablar(FRASES_DENTI.esperando); return; }
    const comando = interpretarComandoDenti(limpia);
    const guiaRuta = guiaParaRuta(ruta);
    const ultimaRespuesta = [...mensajes].reverse().find(m => !m.pendiente && m.respuesta.texto);
    const ofertaPendiente = oferta.current;
    if (comando?.tipo !== "repetir") oferta.current = null;
    switch (comando?.tipo) {
      case "terminar":
        if (modoVozRef.current) terminarVoz(true);
        else agregarLocal(limpia, FRASES_DENTI.despedidaTexto);
        return;
      case "repetir":
        if (ultimaRespuesta && modoVozRef.current) voz.hablar(ultimaRespuesta.respuesta.texto, { firma: ultimaRespuesta.firmaVoz });
        else if (ultimaRespuesta) agregarLocal(limpia, ultimaRespuesta.respuesta.texto, { sugerencias: ultimaRespuesta.respuesta.sugerencias });
        return;
      case "afirmar":
        if (ofertaPendiente) { agregarLocal(limpia, explicarModulo(ofertaPendiente), { sugerencias: ofertaPendiente.sugerencias }); return; }
        if (ultimaRespuesta?.destino) { irA(ultimaRespuesta.destino.href, ultimaRespuesta.destino.titulo, limpia); return; }
        break;
      case "negar":
        if (ofertaPendiente || ultimaRespuesta?.destino) {
          if (ultimaRespuesta?.destino) descartarDestino(ultimaRespuesta.id);
          agregarLocal(limpia, FRASES_DENTI.deAcuerdo);
          return;
        }
        break;
      case "ayuda":
        agregarLocal(limpia, AYUDA_VOZ, { sugerencias: ["Explícame esta página", "¿Cómo va mi rutina?", "Llévame a mis rutinas"] });
        return;
      case "explicar":
        if (guiaRuta) agregarLocal(limpia, explicarModulo(guiaRuta), { sugerencias: guiaRuta.sugerencias });
        else agregarLocal(limpia, FRASES_DENTI.sinGuia);
        return;
      case "navegar":
        navegarA(comando.guia, limpia);
        return;
    }
    void enviar(limpia);
  }
  procesarRef.current = procesarEntrada;

  function activarVoz() {
    modoVozRef.current = true;
    setModoVoz(true);
    guardarSesion(CLAVE_VOZ, "1");
    voz.iniciar();
    ultimoHablado.current = contador.current - 1;
  }
  function iniciarVoz(abrirChat = true) {
    if (!voz.soporte.escuchar) return;
    desbloquearAudioDenti();
    setPista(null);
    setAviso(null);
    if (abrirChat) setAbierto(true);
    activarVoz();
    const guia = guiaParaRuta(ruta);
    if (guia) { guardarSesion(clavePresentado(guia.href), "1"); oferta.current = guia; }
    const saludo = saludoConversacion(guia);
    // Si el último mensaje ya es este saludo (p. ej. tras reintentar el micrófono), no se repite: solo se vuelve a decir.
    const previo = mensajes.at(-1);
    if (previo && !previo.pregunta && previo.respuesta.texto === saludo) {
      ultimoHablado.current = previo.id;
      voz.hablar(saludo, { firma: previo.firmaVoz });
    } else agregarLocal(undefined, saludo);
  }
  function terminarVoz(despedirse: boolean) {
    modoVozRef.current = false;
    setModoVoz(false);
    guardarSesion(CLAVE_VOZ, null);
    oferta.current = null;
    if (despedirse) {
      const despedida = FRASES_DENTI.despedidaVoz;
      voz.activo.current = false;
      agregarLocal(undefined, despedida);
      voz.hablar(despedida, { luegoEscuchar: false });
    } else voz.detener();
  }
  function explicarPista(guia: GuiaModulo, enVoz: boolean) {
    setPista(null);
    if (enVoz) {
      desbloquearAudioDenti();
      activarVoz();
      agregarLocal("Explícame esta página", explicarModulo(guia), { sugerencias: guia.sugerencias });
      return;
    }
    setAbierto(true);
    agregarLocal("Explícame esta página", explicarModulo(guia), { sugerencias: guia.sugerencias });
  }

  // En modo conversación, Denti lee en voz alta cada respuesta nueva y luego vuelve a escuchar.
  useEffect(() => {
    if (!modoVoz) return;
    const ultimoMensaje = mensajes.at(-1);
    if (!ultimoMensaje || ultimoMensaje.pendiente || ultimoMensaje.id <= ultimoHablado.current) return;
    ultimoHablado.current = ultimoMensaje.id;
    voz.hablar(ultimoMensaje.respuesta.texto, { firma: ultimoMensaje.firmaVoz });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mensajes, modoVoz]);

  // El botón de micrófono se coloca a la izquierda del lanzador, cuyo ancho cambia con su texto.
  useEffect(() => {
    const nodo = activador.current;
    if (!nodo || typeof ResizeObserver === "undefined") return;
    const medir = () => setAnchoActivador(nodo.offsetWidth);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(nodo);
    return () => observador.disconnect();
  }, []);

  // Lectura automática: solo respuestas nuevas, con el chat abierto y fuera del modo conversación.
  useEffect(() => {
    const ultimoMensaje = mensajes.at(-1);
    if (!ultimoMensaje || ultimoMensaje.pendiente) return;
    if (!autoLeer || modoVoz || !abierto) { ultimoAutoLeido.current = Math.max(ultimoAutoLeido.current, ultimoMensaje.id); return; }
    if (ultimoMensaje.id <= ultimoAutoLeido.current) return;
    ultimoAutoLeido.current = ultimoMensaje.id;
    void lectura.leer(ultimoMensaje.id, ultimoMensaje.respuesta.texto, ultimoMensaje.firmaVoz);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mensajes, autoLeer, modoVoz, abierto]);

  async function configurarVozNatural(activar: boolean) {
    setConfirmandoVoz(false);
    if (!usuarioIA) return;
    if (activar && !await lectura.comprobar()) {
      lectura.avisar("La voz natural no está disponible en este momento. Denti seguirá usando la voz del navegador.");
      activar = false;
    }
    try {
      if (activar) window.localStorage.setItem(claveVozNatural(usuarioIA), "true");
      else window.localStorage.removeItem(claveVozNatural(usuarioIA));
    } catch { /* Preferencia opcional. */ }
    setVozNatural(activar);
    if (activar) lectura.limpiarAviso();
  }
  function alternarAutoLeer() {
    if (!usuarioIA) return;
    const activar = !autoLeer;
    try {
      if (activar) window.localStorage.setItem(claveAutoLeer(usuarioIA), "true");
      else window.localStorage.removeItem(claveAutoLeer(usuarioIA));
    } catch { /* Preferencia opcional. */ }
    if (!activar) lectura.detener();
    setAutoLeer(activar);
  }

  // Acompañamiento por módulo: presenta cada sección una vez por sesión, o al llegar por una orden.
  useEffect(() => {
    if (!identidadLista) return;
    const llegada = leerSesion(CLAVE_LLEGADA);
    if (llegada) guardarSesion(CLAVE_LLEGADA, null);
    const vozPendiente = !modoVozRef.current && leerSesion(CLAVE_VOZ) === "1";
    // El micrófono no se reactiva por recargar o abrir otra pestaña: solo si la navegación la pidió el paciente a Denti.
    const reanudar = vozPendiente && !!llegada && voz.soporte.escuchar;
    if (vozPendiente && !reanudar) guardarSesion(CLAVE_VOZ, null);
    if (reanudar) activarVoz();
    const guia = guiaParaRuta(ruta);
    if (!guia) { if (reanudar) voz.escuchar(); return; }
    const vieneDeOrden = llegada === guia.href;
    const presentado = leerSesion(clavePresentado(guia.href)) === "1";
    if (modoVozRef.current || vieneDeOrden) {
      if (!presentado || vieneDeOrden) {
        guardarSesion(clavePresentado(guia.href), "1");
        oferta.current = guia;
        if (!modoVozRef.current) setAbierto(true);
        agregarLocal(undefined, presentarModulo(guia), { sugerencias: guia.sugerencias });
      } else if (reanudar) voz.escuchar();
      return;
    }
    if (!presentado && !abiertoRef.current) {
      guardarSesion(clavePresentado(guia.href), "1");
      setPista(guia);
      const temporizador = window.setTimeout(() => setPista(actual => actual === guia ? null : actual), 15_000);
      return () => window.clearTimeout(temporizador);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ruta, identidadLista, voz.soporte.escuchar]);

  function submit(evento: FormEvent<HTMLFormElement>) { evento.preventDefault(); procesarEntrada(texto, false); }
  function alPulsarTecla(evento: TecladoReact<HTMLTextAreaElement>) {
    if (evento.key === "Enter" && !evento.shiftKey && !evento.nativeEvent.isComposing) { evento.preventDefault(); procesarEntrada(texto, false); }
  }
  async function copiar(id: number, contenido: string) {
    try {
      await navigator.clipboard.writeText(contenido);
      setCopiado(id);
      window.setTimeout(() => setCopiado(actual => actual === id ? null : actual), 1800);
    } catch { /* El portapapeles puede no estar disponible. */ }
  }
  function alternarDictado() {
    if (dictando) { reconocimiento.current?.stop(); return; }
    const w = window as unknown as { SpeechRecognition?: ConstructorReconocimiento; webkitSpeechRecognition?: ConstructorReconocimiento };
    const Constructor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Constructor) return;
    const instancia = new Constructor();
    const base = texto ? `${texto.trimEnd()} ` : "";
    instancia.lang = "es-PE";
    instancia.interimResults = true;
    instancia.continuous = false;
    instancia.onresult = evento => {
      const transcripcion = Array.from(evento.results).map(r => r[0]?.transcript ?? "").join("");
      setTexto((base + transcripcion).slice(0, 500));
    };
    instancia.onend = instancia.onerror = () => { setDictando(false); reconocimiento.current = null; entrada.current?.focus(); };
    reconocimiento.current = instancia;
    setDictando(true);
    try { instancia.start(); } catch { setDictando(false); reconocimiento.current = null; }
  }
  function cerrarPanel() { if (!modoVozRef.current) lectura.detener(); reconocimiento.current?.stop(); setAbierto(false); activador.current?.focus(); }
  function nuevaConversacion() {
    lectura.detener();
    if (modoVozRef.current) terminarVoz(false);
    consultaActual.current += 1;
    consultasRutina.current += 1;
    setPensando(false);
    setMensajes([{ id: contador.current++, respuesta: SALUDO }]);
    setObservacion(null);
    setPrecios([]);
    setPreciosEstado("inicial");
    setTexto("");
    entrada.current?.focus();
  }
  function descartarDestino(id: number) {
    setMensajes(prev => prev.map(item => {
      if (item.id !== id) return item;
      const soloPregunta = item.respuesta.texto.startsWith("Puedo llevarte a ");
      return { ...item, destino: undefined, respuesta: soloPregunta ? { ...item.respuesta, texto: FRASES_DENTI.seguimosAqui } : item.respuesta };
    }));
  }

  const ultimo = mensajes.at(-1);
  const inicio = mensajes.length === 1 && !mensajes[0]?.pregunta;
  const guiaActual = guiaParaRuta(ruta);
  const atajos: AtajoDenti[] = guiaActual
    ? [{ texto: "Explícame esta página", detalle: guiaActual.titulo, icono: "duda" }, ...atajosParaRuta(ruta).slice(0, 3)]
    : atajosParaRuta(ruta);
  const puedeConversar = voz.soporte.escuchar && voz.soporte.hablar;
  const puedeVozNatural = !!usuarioIA && lectura.servicio !== "no_disponible";
  const seguimientos = !pensando && ultimo?.pregunta && !ultimo.pendiente ? (ultimo.respuesta.sugerencias ?? []).slice(0, 3) : [];
  const recomendados = precios.filter(p => !ultimo?.respuesta.especialidad
    || ultimo.respuesta.especialidad === "general"
    || filtrar(p.especialidad).includes(ultimo.respuesta.especialidad === "ortodoncia" ? "ortodoncia" : "periodoncia")).slice(0, 5);
  const etiquetaEstado = pensando ? "Escribiendo…" : usarIA ? "En línea · IA educativa" : "En línea · modo privado";

  return <>
    <button ref={activador} type="button" className={styles.activador} data-abierto={abierto}
      onClick={() => { setAviso(null); if (abierto) cerrarPanel(); else setAbierto(true); }}
      aria-expanded={abierto} aria-controls="asistente-dentaia" aria-label={abierto ? "Cerrar asistente Denti" : sinLeer ? "Abrir asistente Denti, tienes una respuesta nueva" : "Abrir asistente Denti"}>
      <span className={styles.activadorMascota}><MascotaDenti pequeno estado={modoVoz ? MASCOTA_POR_VOZ[voz.estado] : undefined} /></span>
      <span className={styles.activadorTexto}>{modoVoz ? ETIQUETA_VOZ[voz.estado] : abierto ? "Cerrar" : "Habla con Denti"}</span>
      {modoVoz && <span className={styles.activadorOnda} data-estado={voz.estado} aria-hidden="true"><i /><i /><i /></span>}
      {(sinLeer || (aviso && !abierto)) && <span className={styles.punto} aria-hidden="true" />}
    </button>

    {!abierto && !modoVoz && puedeConversar && <button type="button" className={styles.activadorVoz} onClick={() => iniciarVoz(false)}
      style={anchoActivador ? { "--ancho-activador": `${anchoActivador}px` } as CSSProperties : undefined}
      aria-label="Hablar con Denti por voz sin abrir el chat" title="Hablar por voz">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
    </button>}

    {!abierto && modoVoz && <aside className={styles.companero} data-estado={voz.estado} aria-label="Conversación por voz con Denti">
      <button type="button" className={styles.companeroMascota} onClick={() => voz.estado === "escuchando" ? voz.pausar() : voz.tomarTurno()}
        aria-label={voz.estado === "escuchando" ? "Pausar el micrófono" : voz.estado === "hablando" ? "Interrumpir a Denti y hablar" : "Hablar con Denti"}>
        <MascotaDenti grande estado={MASCOTA_POR_VOZ[voz.estado]} />
      </button>
      <div className={styles.companeroTexto} aria-live="polite">
        <strong>{ETIQUETA_VOZ[voz.estado]}</strong>
        <p>{voz.error || voz.parcial || (voz.estado === "hablando" && ultimo && !ultimo.pendiente ? subtitular(ultimo.respuesta.texto)
          : voz.estado === "escuchando" ? "Habla con naturalidad: «explícame esta página» o «llévame a mis rutinas»."
          : voz.estado === "pausado" ? "Toca a Denti cuando quieras seguir." : voz.estado === "pensando" ? "Preparando tu respuesta…" : "")}</p>
      </div>
      <div className={styles.companeroAcciones}>
        <button type="button" className={styles.companeroPrincipal} onClick={() => voz.estado === "escuchando" ? voz.pausar() : voz.tomarTurno()}>
          {voz.estado === "escuchando" ? "Pausar" : voz.estado === "hablando" ? "Interrumpir" : "Hablar"}
        </button>
        <button type="button" onClick={() => setAbierto(true)}>Ver chat</button>
        <button type="button" onClick={() => terminarVoz(true)}>Terminar</button>
      </div>
    </aside>}

    {!abierto && !modoVoz && aviso && <aside className={styles.avisoFlotante} role="status" aria-label="Aviso de Denti">
      <div className={styles.avisoIcono}><MascotaDenti pequeno /></div>
      <div className={styles.avisoTexto}>
        <strong>{aviso.titulo}</strong>
        <p>{aviso.texto}</p>
        <div className={styles.avisoAcciones}>
          {aviso.href && <Link href={aviso.href} onClick={() => setAviso(null)}>{aviso.accion ?? "Ver más"}</Link>}
          <button type="button" onClick={() => { setAviso(null); setAbierto(true); }}>Hablar con Denti</button>
        </div>
      </div>
      <button type="button" className={styles.cerrarAviso} aria-label="Descartar aviso de Denti" onClick={() => setAviso(null)}><Icono nombre="cerrar" size={16} /></button>
    </aside>}

    {!abierto && !modoVoz && !aviso && pista && <aside className={styles.pista} role="status" aria-label="Sugerencia de Denti">
      <div className={styles.avisoIcono}><MascotaDenti pequeno /></div>
      <div className={styles.avisoTexto}>
        <strong>¿Te explico {pista.titulo}?</strong>
        <p>{pista.resumen}</p>
        <div className={styles.avisoAcciones}>
          <button type="button" className={styles.pistaPrincipal} onClick={() => explicarPista(pista, false)}>Explícame</button>
          {puedeConversar && <button type="button" onClick={() => explicarPista(pista, true)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" /></svg> Dímelo en voz alta</button>}
        </div>
      </div>
      <button type="button" className={styles.cerrarAviso} aria-label="Descartar sugerencia de Denti" onClick={() => setPista(null)}><Icono nombre="cerrar" size={16} /></button>
    </aside>}

    {abierto && <section id="asistente-dentaia" className={styles.panel} data-ampliado={ampliado} role="dialog" aria-label="Denti, asistente de cuidado bucal" aria-modal="false"
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); cerrarPanel(); } }}>
      <header className={styles.encabezado}>
        <span className={styles.avatarEncabezado}><MascotaDenti pequeno pensando={pensando} estado={modoVoz ? MASCOTA_POR_VOZ[voz.estado] : lectura.fase === "reproduciendo" ? "hablando" : undefined} /></span>
        <div className={styles.identidad}>
          <strong>Denti</strong>
          <small><span className={styles.estadoPunto} data-ia={usarIA} data-pensando={pensando} aria-hidden="true" />{etiquetaEstado}</small>
        </div>
        <div className={styles.accionesEncabezado}>
          {puedeConversar && <button type="button" className={styles.botonVozEncabezado} data-activo={modoVoz} onClick={() => modoVoz ? terminarVoz(false) : iniciarVoz(true)}
            aria-pressed={modoVoz} aria-label={modoVoz ? "Terminar conversación por voz" : "Conversar por voz"} title={modoVoz ? "Terminar conversación por voz" : "Conversar por voz"}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" /></svg></button>}
          {!inicio && <button type="button" onClick={nuevaConversacion} aria-label="Nueva conversación" title="Nueva conversación"><Icono nombre="actualizar" size={17} /></button>}
          <button type="button" className={styles.botonAmpliar} onClick={() => setAmpliado(v => !v)} aria-pressed={ampliado} aria-label={ampliado ? "Reducir ventana" : "Ampliar ventana"} title={ampliado ? "Reducir" : "Ampliar"}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={ampliado ? "M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5" : "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"} />
            </svg>
          </button>
          <button type="button" onClick={cerrarPanel} aria-label="Cerrar asistente" title="Cerrar"><Icono nombre="cerrar" size={18} /></button>
        </div>
      </header>

      <div className={styles.barraPrivacidad} data-ia={usarIA}>
        <Icono nombre={usarIA ? "destello" : "privacidad"} size={15} />
        <span>{usarIA ? "IA activada: tus preguntas se envían a OpenAI, nunca tus fotos." : "Modo privado: tus preguntas no salen de DentaIA."}</span>
        {usarIA
          ? <button type="button" disabled={pensando} onClick={() => configurarIA(false)}>Usar modo privado</button>
          : <button type="button" disabled={!usuarioIA} onClick={() => setConfirmandoIA(v => !v)} aria-expanded={confirmandoIA} aria-controls="denti-consentimiento">Activar IA</button>}
      </div>

      {(vozDisponible || puedeVozNatural) && <div className={styles.barraVoz}>
        <button type="button" role="switch" aria-checked={vozNatural} className={styles.interruptorVoz} disabled={!usuarioIA}
          onClick={() => vozNatural ? void configurarVozNatural(false) : setConfirmandoVoz(v => !v)}
          aria-controls="denti-consentimiento-voz" title="Voz más natural generada por ElevenLabs">
          <span className={styles.interruptorPista} aria-hidden="true"><i /></span>Voz natural
        </button>
        <button type="button" role="switch" aria-checked={autoLeer} className={styles.interruptorVoz} disabled={!usuarioIA} onClick={() => { desbloquearAudioDenti(); alternarAutoLeer(); }}>
          <span className={styles.interruptorPista} aria-hidden="true"><i /></span>Leer respuestas en voz alta
        </button>
      </div>}
      {lectura.aviso && <p className={styles.avisoVoz} role="status">
        <span>{lectura.aviso}</span>
        <button type="button" onClick={lectura.limpiarAviso} aria-label="Cerrar aviso"><Icono nombre="cerrar" size={14} /></button>
      </p>}

      {((confirmandoIA && !usarIA) || (confirmandoVoz && !vozNatural)) && <div className={styles.zonaConsentimiento}>
          {confirmandoIA && !usarIA && <div id="denti-consentimiento" className={styles.consentimiento}>
            <strong><Icono nombre="destello" size={16} /> Activar respuestas con IA</strong>
            <p>Para respuestas más naturales, Denti enviará a OpenAI tu pregunta, tus tres últimos mensajes y la sección del portal en la que estás. No enviamos fotos, nombre ni correo.</p>
            <p>La IA es educativa: no diagnostica ni reemplaza a un odontólogo. Puedes volver al modo privado cuando quieras.</p>
            <div className={styles.consentimientoAcciones}>
              <button type="button" className={styles.botonPrincipal} onClick={() => configurarIA(true)}>Aceptar y activar</button>
              <button type="button" className={styles.botonSecundario} onClick={() => setConfirmandoIA(false)}>Ahora no</button>
            </div>
          </div>}

          {confirmandoVoz && !vozNatural && <div id="denti-consentimiento-voz" className={styles.consentimiento} data-tipo="voz">
            <strong><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" /></svg> Activar voz natural</strong>
            <p>Denti leerá sus respuestas con una voz más natural generada por ElevenLabs, un proveedor externo de voz. Solo se envía el texto de las respuestas de Denti: nunca tus fotos, tu nombre, tu correo ni tu historial. Los audios no se guardan.</p>
            <p>Si la voz natural no está disponible o se agota su uso, Denti usará la voz del navegador. Denti orienta, pero no sustituye el diagnóstico profesional.</p>
            <div className={styles.consentimientoAcciones}>
              <button type="button" className={styles.botonPrincipal} onClick={() => { desbloquearAudioDenti(); void configurarVozNatural(true); }}>Aceptar y activar</button>
              <button type="button" className={styles.botonSecundario} onClick={() => setConfirmandoVoz(false)}>Ahora no</button>
            </div>
          </div>}
      </div>}

      <div className={styles.cuerpo} ref={cuerpo} role="log" aria-live="polite" aria-relevant="additions" aria-busy={pensando}>
        {inicio ? <div className={styles.bienvenida}>
          <span className={styles.bienvenidaMascota}><MascotaDenti /></span>
          <h2>{primerNombre ? `${saludoDenti(new Date().getHours()).replace("!", "")}, ${primerNombre}!` : saludoDenti(new Date().getHours())}</h2>
          <p>{SALUDO.texto}</p>
          {puedeConversar && <button type="button" className={styles.ctaVoz} onClick={() => iniciarVoz()}>
            <span className={styles.ctaVozOrbe} aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg></span>
            <span><strong>Conversar por voz</strong><small>Te explico cada módulo y te llevo donde necesites, sin escribir.</small></span>
          </button>}
          <div className={styles.atajos} aria-label="Preguntas sugeridas">
            {atajos.map(a => <button key={a.texto} type="button" disabled={pensando} onClick={() => procesarEntrada(a.texto, false)}>
              <span className={styles.atajoIcono}><Icono nombre={ICONOS_ATAJO[a.icono]} size={18} /></span>
              <span><strong>{a.texto}</strong><small>{a.detalle}</small></span>
            </button>)}
          </div>
        </div> : mensajes.map(m => <div className={styles.intercambio} key={m.id}>
          {m.pregunta && <p className={styles.pregunta}>{m.pregunta}</p>}
          {!m.pregunta && !m.pendiente ? <div className={styles.respuesta}><TextoRespuesta texto={m.respuesta.texto} /></div> : m.pendiente ? <div className={styles.escribiendo} role="status">
            <span className={styles.puntos} aria-hidden="true"><i /><i /><i /></span>
            <span className={styles.sr}>Denti está preparando tu respuesta</span>
          </div> : <div className={m.respuesta.alerta ? styles.alerta : styles.respuesta}>
            {m.respuesta.alerta && <span className={styles.etiquetaAlerta}><Icono nombre="alerta" size={15} /> Atención prioritaria</span>}
            <TextoRespuesta texto={m.respuesta.texto} />
            {m.progreso && <div className={styles.progreso}>
              <div className={styles.progresoCabecera}><span>Rutina de hoy</span><strong>{m.progreso.hechas}/{m.progreso.total}</strong></div>
              <div className={styles.barra} role="progressbar" aria-label="Progreso de la rutina de hoy" aria-valuemin={0} aria-valuemax={m.progreso.total} aria-valuenow={m.progreso.hechas}>
                <i style={{ width: `${Math.round(m.progreso.hechas / m.progreso.total * 100)}%` }} />
              </div>
              {m.progreso.siguiente && <small>Siguiente: {m.progreso.siguiente}</small>}
            </div>}
            {m.destino && <div className={styles.destino}>
              <span className={styles.destinoIcono}><Icono nombre={m.destino.tipo === "guia" ? "escudo" : "flecha"} size={17} /></span>
              <span className={styles.destinoTexto}><small>{m.destino.tipo === "guia" ? "Guía recomendada" : "Espacio de DentaIA"}</small><strong>{m.destino.titulo}</strong></span>
              <div className={styles.destinoAcciones}>
                <Link href={m.destino.href} onClick={() => setAbierto(false)} className={styles.botonPrincipal}>{m.destino.tipo === "guia" ? "Abrir guía" : "Ir ahora"}</Link>
                <button type="button" className={styles.botonSecundario} onClick={() => descartarDestino(m.id)}>Ahora no</button>
              </div>
            </div>}
            {m.respuesta.enlaces.length > 0 && <div className={styles.enlaces}>{m.respuesta.enlaces.map(enlace =>
              <Link key={enlace.href} href={enlace.href} onClick={() => setAbierto(false)}>{enlace.etiqueta}<span aria-hidden="true"> →</span></Link>)}</div>}
            {m.respuesta.guias.length > 0 && <details className={styles.fuentes}>
              <summary>Fuentes ({m.respuesta.guias.length})</summary>
              <div className={styles.listaFuentes}>
                {m.respuesta.guias.map(id => {
                  const g = GUIAS_BUCALES.find(item => item.id === id);
                  return g ? <div className={styles.fuente} key={id}>
                    <strong>{g.titulo}</strong>
                    <a href={g.fuente.url} target="_blank" rel="noopener noreferrer">{g.fuente.nombre} ↗<span className={styles.sr}> (se abre en otra pestaña)</span></a>
                  </div> : null;
                })}
              </div>
            </details>}
            <div className={styles.meta}>
              {m.origen === "llm" && <small className={styles.origen}><Icono nombre="destello" size={12} /> Respuesta de IA · educativa</small>}
              {m.origen === "guiado" && m.intentoIA && !m.respuesta.alerta && <small className={styles.origen}>Respuesta local: la IA no estuvo disponible</small>}
              <span className={styles.herramientasMensaje}>
                {(vozDisponible || vozNatural) && (lectura.leyendo === m.id ? <>
                  {lectura.fase === "generando"
                    ? <span className={styles.generandoVoz} role="status" title="Generando voz"><span className={styles.giroVoz} aria-hidden="true" /><span className={styles.sr}>Generando voz…</span></span>
                    : <button type="button" onClick={lectura.fase === "pausado" ? lectura.reanudar : lectura.pausar} data-activo="true"
                      aria-label={lectura.fase === "pausado" ? "Reanudar lectura" : "Pausar lectura"} title={lectura.fase === "pausado" ? "Reanudar" : "Pausar"}>
                      {lectura.fase === "pausado"
                        ? <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" /></svg>
                        : <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></svg>}
                    </button>}
                  <button type="button" onClick={lectura.detener} aria-label="Detener lectura" title="Detener">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
                  </button>
                </> : <button type="button" onClick={() => { desbloquearAudioDenti(); void lectura.leer(m.id, m.respuesta.texto, m.firmaVoz); }} aria-label="Escuchar respuesta" title={vozNatural ? "Escuchar con voz natural" : "Escuchar"}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Zm4.5 3.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" /></svg>
                </button>)}
                <button type="button" onClick={() => void copiar(m.id, m.respuesta.texto)} aria-label={copiado === m.id ? "Respuesta copiada" : "Copiar respuesta"} title={copiado === m.id ? "Copiado" : "Copiar"} data-activo={copiado === m.id}>
                  {copiado === m.id ? <Icono nombre="check" size={15} />
                    : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h10" /></svg>}
                </button>
              </span>
            </div>
          </div>}
        </div>)}

        {!inicio && ultimo?.respuesta.especialidad && preciosEstado === "cargando" && <div className={styles.recursos} role="status"><span className={styles.esqueleto} /><span className={styles.esqueleto} /><span className={styles.sr}>Consultando servicios publicados…</span></div>}
        {!inicio && ultimo?.respuesta.especialidad && preciosEstado === "error" && <p className={styles.nota} role="alert">No pude cargar precios ahora. Consulta el directorio y verifica con cada profesional.</p>}
        {!inicio && ultimo?.respuesta.especialidad && preciosEstado === "listo" && <div className={styles.recursos}>
          <div className={styles.recursosCabecera}><strong>Servicios publicados</strong><small>Precios informativos; confirma con cada profesional.</small></div>
          {recomendados.length ? recomendados.map(p => <div className={styles.servicio} key={p.id}>
            <div className={styles.servicioFila}><strong>{p.nombre}</strong>
              <span className={styles.precio}>{p.monto === null ? "A consultar" : p.moneda === "PEN" ? `S/ ${p.monto.toFixed(2)}` : `${p.moneda} ${p.monto.toFixed(2)}`}</span></div>
            <span>{p.profesional} · {p.distrito} · {p.especialidad}</span>
            {p.demo ? <small className={styles.demo}>Perfil de demostración: no es un profesional verificado ni admite citas reales.</small>
              : <Link href={`/panel/odontologos/${encodeURIComponent(p.dentista)}`} onClick={() => setAbierto(false)}>Ver perfil →</Link>}
          </div>) : <p className={styles.nota}>No hay servicios publicados para mostrar. No inventaré precios ni profesionales.</p>}
        </div>}
      </div>

      <div className={styles.pie}>
        {seguimientos.length > 0 && <div className={styles.sugerencias} aria-label="Preguntas de seguimiento">
          {seguimientos.map(s => <button key={s} type="button" onClick={() => procesarEntrada(s, false)}>{s}</button>)}
        </div>}
        {modoVoz ? <div className={styles.voz} data-estado={voz.estado}>
          <button type="button" className={styles.orbe} data-estado={voz.estado}
            onClick={() => voz.estado === "escuchando" ? voz.pausar() : voz.tomarTurno()}
            aria-label={voz.estado === "escuchando" ? "Pausar el micrófono" : voz.estado === "hablando" ? "Interrumpir a Denti y hablar" : "Hablar con Denti"}>
            <span className={styles.orbeHalo} aria-hidden="true" /><span className={styles.orbeHalo} aria-hidden="true" />
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>
          <div className={styles.vozTexto} aria-live="polite">
            <strong>{ETIQUETA_VOZ[voz.estado]}</strong>
            <span>{voz.error || voz.parcial || (voz.estado === "hablando" ? "Toca el micrófono para interrumpir." : voz.estado === "pausado" ? "Toca el micrófono cuando quieras seguir." : voz.estado === "escuchando" ? "Habla con naturalidad: «explícame esta página»." : "")}</span>
          </div>
          <div className={styles.vozAcciones}>
            <button type="button" onClick={() => terminarVoz(false)}>Usar teclado</button>
            <button type="button" onClick={() => terminarVoz(true)}>Terminar</button>
          </div>
          <small className={styles.vozPrivacidad}>Tu navegador reconoce la voz; en Chrome y Edge el audio puede procesarse en sus servidores.</small>
        </div> : <form onSubmit={submit} className={styles.formulario} data-dictando={dictando}>
          <label htmlFor="pregunta-asistente" className={styles.sr}>Escribe tu pregunta para Denti</label>
          <textarea ref={entrada} id="pregunta-asistente" rows={1} value={texto} maxLength={500}
            onChange={e => setTexto(e.target.value)} onKeyDown={alPulsarTecla}
            placeholder={dictando ? "Te escucho…" : "Escribe tu duda o pide una guía…"} />
          {dictadoDisponible && <button type="button" className={styles.botonMicro} onClick={alternarDictado} aria-pressed={dictando}
            aria-label={dictando ? "Detener dictado" : "Dictar pregunta por voz"} title={dictando ? "Detener dictado" : "Dictar por voz"} disabled={pensando}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>}
          <button type="submit" className={styles.botonEnviar} disabled={!texto.trim() || pensando} aria-label="Enviar pregunta" title="Enviar">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5m0 0-6 6m6-6 6 6" /></svg>
          </button>
        </form>}
        <small className={styles.aviso}>Orientación educativa, no diagnóstico. Ante dolor intenso o hinchazón, busca atención presencial.</small>
      </div>
    </section>}
  </>;
}

/**
 * Reproductor único para la voz de Denti: nunca suenan dos audios a la vez.
 * Reproducir un audio nuevo detiene el anterior. Es independiente de React para poder probarlo.
 */
import { contextoAudioActivo, publicarNivelVoz } from "./nivelVoz";

export type EstadoReproductor = "inactivo" | "reproduciendo" | "pausado";
export type FinReproduccion = "fin" | "detenido" | "error";

type AudioMinimo = Pick<HTMLAudioElement, "play" | "pause" | "removeAttribute" | "load"> & {
  src: string; currentTime: number; onended: (() => void) | null; onerror: (() => void) | null;
};

export function crearReproductor(crearAudio: () => AudioMinimo = () => new Audio() as unknown as AudioMinimo) {
  let audio: AudioMinimo | null = null;
  let estado: EstadoReproductor = "inactivo";
  let terminar: ((fin: FinReproduccion) => void) | null = null;
  const oyentes = new Set<(estado: EstadoReproductor) => void>();
  let fuente: MediaElementAudioSourceNode | null = null;
  let analizador: AnalyserNode | null = null;
  let cuadro = 0;

  /* Mide el volumen real para animar la boca de Denti. Solo con un contexto de audio ya activo. */
  function analizar(elemento: AudioMinimo) {
    if (typeof HTMLMediaElement === "undefined" || !(elemento instanceof HTMLMediaElement) || typeof requestAnimationFrame === "undefined") return;
    const ctx = contextoAudioActivo();
    if (!fuente) {
      if (!ctx) return;
      try {
        fuente = ctx.createMediaElementSource(elemento);
        analizador = ctx.createAnalyser();
        analizador.fftSize = 512;
        fuente.connect(analizador);
        analizador.connect(ctx.destination);
      } catch { fuente = null; analizador = null; return; }
    } else if (fuente.context.state === "suspended") void (fuente.context as AudioContext).resume();
    const medidor = analizador;
    if (!medidor) return;
    const datos = new Uint8Array(medidor.fftSize);
    cancelAnimationFrame(cuadro);
    const paso = () => {
      if (estado === "inactivo") { publicarNivelVoz(0); return; }
      if (estado === "reproduciendo") {
        medidor.getByteTimeDomainData(datos);
        let suma = 0;
        for (const v of datos) { const d = (v - 128) / 128; suma += d * d; }
        publicarNivelVoz(Math.sqrt(suma / datos.length) * 4.5);
      } else publicarNivelVoz(0);
      cuadro = requestAnimationFrame(paso);
    };
    cuadro = requestAnimationFrame(paso);
  }

  const cambiar = (nuevo: EstadoReproductor) => { estado = nuevo; oyentes.forEach(o => o(nuevo)); };
  const cerrar = (fin: FinReproduccion) => {
    const resolver = terminar;
    terminar = null;
    if (audio) { audio.onended = null; audio.onerror = null; }
    cambiar("inactivo");
    resolver?.(fin);
  };

  return {
    get estado() { return estado; },
    suscribir(oyente: (estado: EstadoReproductor) => void) { oyentes.add(oyente); return () => { oyentes.delete(oyente); }; },
    /** Reproduce una URL de audio y resuelve cuando termina, se detiene o falla. */
    reproducir(url: string): Promise<FinReproduccion> {
      if (terminar) { audio?.pause(); cerrar("detenido"); }
      audio ??= crearAudio();
      const actual = audio;
      return new Promise<FinReproduccion>(resolver => {
        terminar = resolver;
        actual.onended = () => cerrar("fin");
        actual.onerror = () => cerrar("error");
        actual.src = url;
        actual.currentTime = 0;
        cambiar("reproduciendo");
        analizar(actual);
        actual.play().catch(() => { if (terminar === resolver) cerrar("error"); });
      });
    },
    pausar() { if (audio && estado === "reproduciendo") { audio.pause(); cambiar("pausado"); } },
    reanudar() {
      if (!audio || estado !== "pausado") return;
      const resolver = terminar;
      cambiar("reproduciendo");
      audio.play().catch(() => { if (terminar === resolver) cerrar("error"); });
    },
    detener() { if (!terminar) return; audio?.pause(); cerrar("detenido"); },
    /** Detiene y suelta el elemento de audio (al cerrar el chat o desmontar). */
    liberar() {
      this.detener();
      if (typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(cuadro);
      try { fuente?.disconnect(); analizador?.disconnect(); } catch { /* ya desconectado */ }
      fuente = null; analizador = null;
      if (audio) { audio.removeAttribute("src"); audio.load(); audio = null; }
      oyentes.clear();
    },
  };
}
export type ReproductorAudio = ReturnType<typeof crearReproductor>;

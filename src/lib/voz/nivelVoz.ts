/**
 * Nivel de voz de Denti (0 a 1) mientras suena el audio natural.
 * La mascota se suscribe para mover la boca al ritmo real de la voz.
 * Si nadie publica niveles (voz del navegador), la mascota usa una animación genérica.
 */
type Oyente = (nivel: number) => void;
const oyentes = new Set<Oyente>();

export function publicarNivelVoz(nivel: number) {
  const valor = Math.max(0, Math.min(1, nivel));
  oyentes.forEach(o => o(valor));
}
export function suscribirNivelVoz(oyente: Oyente) {
  oyentes.add(oyente);
  return () => { oyentes.delete(oyente); };
}

/* Contexto de audio compartido. Debe crearse durante un gesto del usuario para no quedar suspendido. */
let contexto: AudioContext | null = null;
export function desbloquearAudioDenti() {
  if (typeof window === "undefined") return;
  const Constructor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Constructor) return;
  try {
    contexto ??= new Constructor();
    if (contexto.state === "suspended") void contexto.resume();
  } catch { contexto = null; }
}
/** Solo devuelve el contexto si ya está activo: así nunca silenciamos un audio. */
export function contextoAudioActivo(): AudioContext | null {
  return contexto && contexto.state === "running" ? contexto : null;
}

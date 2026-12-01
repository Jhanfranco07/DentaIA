import "server-only";

/**
 * Cliente mínimo de Text to Speech de ElevenLabs (solo servidor).
 * Doc: POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}, cabecera xi-api-key.
 * Modelo por defecto: eleven_flash_v2_5 (español, ~100 ms, mitad de coste por carácter).
 * Nunca registra la clave, el texto ni el audio.
 */
export const MODELO_TTS_POR_DEFECTO = "eleven_flash_v2_5";
/** Formato MP3 ligero (22,05 kHz, 32 kbps): suficiente para voz y disponible en el plan gratuito. */
export const FORMATO_SALIDA = "mp3_22050_32";
const MAX_AUDIO_BYTES = 2_000_000;

export type CodigoErrorTTS = "sin_credenciales" | "credenciales_invalidas" | "cuota" | "limite_proveedor" | "plan" | "proveedor" | "tiempo";
export class ErrorElevenLabs extends Error {
  constructor(public readonly codigo: CodigoErrorTTS) { super(`ElevenLabs: ${codigo}`); this.name = "ErrorElevenLabs"; }
}

export type ConfiguracionElevenLabs = { apiKey: string; voiceId: string; modelo: string };

/** Lee la configuración sin exponerla; devuelve null si falta o no tiene un formato plausible. */
export function configuracionElevenLabs(): ConfiguracionElevenLabs | null {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim();
  const modelo = process.env.ELEVENLABS_MODEL_ID?.trim() || MODELO_TTS_POR_DEFECTO;
  if (!apiKey || !voiceId || !/^[A-Za-z0-9]{8,64}$/.test(voiceId) || !/^[a-z0-9_]{3,64}$/.test(modelo)) return null;
  return { apiKey, voiceId, modelo };
}

/** Clasifica un error de ElevenLabs a partir del estado HTTP y de detail.status, sin propagar el cuerpo. */
export function clasificarErrorElevenLabs(status: number, detalle: string): CodigoErrorTTS {
  const d = detalle.toLowerCase();
  if (d.includes("quota") || d.includes("credits") || d.includes("character_limit")) return "cuota";
  if (status === 401) return "credenciales_invalidas";
  if (status === 402 || d.includes("payment") || d.includes("subscription") || d.includes("plan")) return "plan";
  if (status === 429) return "limite_proveedor";
  return "proveedor";
}

async function leerDetalle(respuesta: Response): Promise<string> {
  try {
    const texto = (await respuesta.text()).slice(0, 4000);
    const json: unknown = JSON.parse(texto);
    const detalle = (json as { detail?: unknown })?.detail;
    if (typeof detalle === "string") return detalle.slice(0, 200);
    if (detalle && typeof detalle === "object" && typeof (detalle as { status?: unknown }).status === "string") return (detalle as { status: string }).status.slice(0, 200);
    return "";
  } catch { return ""; }
}

export async function sintetizarVoz(texto: string, opciones: { signal?: AbortSignal; configuracion?: ConfiguracionElevenLabs | null } = {}): Promise<ArrayBuffer> {
  const config = opciones.configuracion === undefined ? configuracionElevenLabs() : opciones.configuracion;
  if (!config) throw new ErrorElevenLabs("sin_credenciales");
  const url = new URL(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(config.voiceId)}`);
  url.searchParams.set("output_format", FORMATO_SALIDA);
  let respuesta: Response;
  try {
    respuesta = await fetch(url, {
      method: "POST", cache: "no-store", redirect: "error",
      headers: { "xi-api-key": config.apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({
        text: texto, model_id: config.modelo, language_code: "es",
        // Flash v2.5 no normaliza números por defecto; así lee bien precios y fechas.
        apply_text_normalization: "on",
        voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 },
      }),
      signal: AbortSignal.any([opciones.signal ?? new AbortController().signal, AbortSignal.timeout(15_000)]),
    });
  } catch (causa) {
    throw new ErrorElevenLabs(causa instanceof DOMException && (causa.name === "TimeoutError" || causa.name === "AbortError") ? "tiempo" : "proveedor");
  }
  if (!respuesta.ok) throw new ErrorElevenLabs(clasificarErrorElevenLabs(respuesta.status, await leerDetalle(respuesta)));
  const tipo = respuesta.headers.get("content-type") ?? "";
  if (tipo && !tipo.startsWith("audio/") && !tipo.startsWith("application/octet-stream")) throw new ErrorElevenLabs("proveedor");
  const audio = await respuesta.arrayBuffer();
  if (!audio.byteLength || audio.byteLength > MAX_AUDIO_BYTES) throw new ErrorElevenLabs("proveedor");
  return audio;
}

import { esManifiestoModelos, esRespuestaKidsMl, modulosSolicitados, politicaEjecucion, respuestaSinLesionSeg, type ManifiestoModelos, type RespuestaKidsMl } from "./contrato.ts";
import type { ConfiguracionMultimodelo } from "./configuracion.ts";
import type { ImagenInspeccionada } from "./imagen.ts";

type Habilitada = Extract<ConfiguracionMultimodelo, { habilitado: true }>;
export type FalloProveedor =
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_REJECTED"
  | "PROVIDER_INVALID_RESPONSE"
  | "REMOTE_LESIONSEG_ENABLED";
export type ResultadoProveedor =
  | { ok: true; respuesta: RespuestaKidsMl; politica: "sin_lesionseg" | "con_seleccion" }
  | { ok: false; fallo: FalloProveedor };

/** Límite compatible con funciones de Vercel de 60 s: deja margen para autenticación y respuesta. */
export const TIEMPO_ANALISIS_MS = 45_000;
const TIEMPO_MANIFIESTO_MS = 8_000;
const VIGENCIA_MANIFIESTO_MS = 5 * 60_000;
const MAX_RESPUESTA_BYTES = 6 * 1024 * 1024;

let cache: { clave: string; hasta: number; manifiesto: ManifiestoModelos } | null = null;

/** Solo para pruebas. */
export function reiniciarCacheManifiesto() { cache = null; }

async function leerJsonAcotado(respuesta: Response): Promise<unknown> {
  const largo = Number(respuesta.headers.get("content-length") ?? "0");
  if (largo > MAX_RESPUESTA_BYTES) throw new Error("RESPONSE_TOO_LARGE");
  const textoRespuesta = await respuesta.text();
  if (textoRespuesta.length > MAX_RESPUESTA_BYTES) throw new Error("RESPONSE_TOO_LARGE");
  return JSON.parse(textoRespuesta);
}

export async function manifiestoModelos(cfg: Habilitada, fetcher: typeof fetch = fetch): Promise<ManifiestoModelos | null> {
  const clave = cfg.base.origin;
  if (cache && cache.clave === clave && cache.hasta > Date.now()) return cache.manifiesto;
  try {
    const r = await fetcher(new URL("/v1/models", cfg.base), {
      headers: { Authorization: `Bearer ${cfg.clave}`, Accept: "application/json" },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIEMPO_MANIFIESTO_MS),
    });
    if (!r.ok) return null;
    const cuerpo = await leerJsonAcotado(r);
    if (!esManifiestoModelos(cuerpo)) return null;
    cache = { clave, hasta: Date.now() + VIGENCIA_MANIFIESTO_MS, manifiesto: cuerpo };
    return cuerpo;
  } catch {
    return null;
  }
}

/**
 * Envía la imagen al servicio remoto. Solo viaja la imagen y parámetros técnicos:
 * ningún nombre, correo, identificador de usuario ni historial.
 *
 * Garantía LesionSeg: antes de enviar la foto se consulta el manifiesto. Solo se llama si el servidor
 * tiene LesionSeg apagado o admite la selección de modelos por solicitud; después se verifica en la
 * respuesta que LesionSeg no se ejecutó. Cualquier incumplimiento bloquea el resultado.
 */
export async function analizarConKidsMl(
  cfg: Habilitada,
  imagen: { bytes: Uint8Array; info: ImagenInspeccionada },
  fetcher: typeof fetch = fetch,
): Promise<ResultadoProveedor> {
  const manifiesto = await manifiestoModelos(cfg, fetcher);
  if (!manifiesto) return { ok: false, fallo: "PROVIDER_UNAVAILABLE" };
  const politica = politicaEjecucion(manifiesto);
  if (politica === "bloqueado") return { ok: false, fallo: "REMOTE_LESIONSEG_ENABLED" };

  const solicitados = modulosSolicitados(cfg.modulos);
  const extension = imagen.info.mime === "image/png" ? "png" : imagen.info.mime === "image/webp" ? "webp" : "jpg";
  const form = new FormData();
  form.append("image", new Blob([imagen.bytes as BlobPart], { type: imagen.info.mime }), `captura.${extension}`);
  form.append("request_data", JSON.stringify({
    intraoral_view: "unknown",
    orientation: "unknown",
    analysis_mode: "deployment",
    include_depth: false,
    ...(politica === "con_seleccion" ? { modules: solicitados } : {}),
  }));

  let r: Response;
  try {
    r = await fetcher(new URL("/v1/analyze", cfg.base), {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.clave}`, Accept: "application/json" },
      body: form, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIEMPO_ANALISIS_MS),
    });
  } catch (causa) {
    const tiempo = causa instanceof DOMException && (causa.name === "TimeoutError" || causa.name === "AbortError");
    return { ok: false, fallo: tiempo ? "PROVIDER_TIMEOUT" : "PROVIDER_UNAVAILABLE" };
  }
  if (r.status === 401 || r.status === 403 || r.status === 413 || r.status === 415 || r.status === 422) return { ok: false, fallo: "PROVIDER_REJECTED" };
  if (!r.ok) return { ok: false, fallo: "PROVIDER_UNAVAILABLE" };
  let cuerpo: unknown;
  try {
    cuerpo = await leerJsonAcotado(r);
  } catch {
    return { ok: false, fallo: "PROVIDER_INVALID_RESPONSE" };
  }
  if (!esRespuestaKidsMl(cuerpo)) return { ok: false, fallo: "PROVIDER_INVALID_RESPONSE" };
  // El perfil remoto pudo cambiar entre el manifiesto y la inferencia: se verifica la propia respuesta.
  if (!respuestaSinLesionSeg(cuerpo, politica, solicitados)) {
    cache = null;
    return { ok: false, fallo: "REMOTE_LESIONSEG_ENABLED" };
  }
  return { ok: true, respuesta: cuerpo, politica };
}

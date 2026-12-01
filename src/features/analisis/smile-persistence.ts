import { isSmileResult, type SmileAnalysisResponse, type SmileResult } from "./smile-contract.ts";

/** Versión del consentimiento de almacenamiento Smile (`smile_analysis_consents.consent_version`). */
export const SMILE_STORAGE_CONSENT_VERSION = "smile-storage.v1";
/** Cabeceras de la petición de análisis: se leen antes del limitador y sin abrir el cuerpo. */
export const CABECERA_GUARDAR = "x-dentaia-guardar";
export const CABECERA_OPERACION = "x-dentaia-operacion";
export const SMILE_ENGINE_VERSION_PREFIX = "Smile V17";
const MAX_OVERLAY_BYTES = 8 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type SolicitudGuardado = { guardar: false } | { guardar: true; operacion: string } | { invalida: true };

/** El guardado es opcional; si se pide, exige una clave de operación UUID estable para los reintentos. */
export function leerSolicitudGuardado(headers: Headers): SolicitudGuardado {
  const guardar = headers.get(CABECERA_GUARDAR);
  const operacion = headers.get(CABECERA_OPERACION);
  if (guardar === null && operacion === null) return { guardar: false };
  if (guardar !== "1" || !operacion || !UUID.test(operacion)) return { invalida: true };
  return { guardar: true, operacion: operacion.toLowerCase() };
}

export type EstadoPersistido = "completed" | "not_evaluable";

/** Solo se persisten resultados válidos del contrato; la etiqueta conserva el estado original en el JSON. */
export function estadoPersistido(result: SmileResult): EstadoPersistido {
  return result.status === "not_evaluable" ? "not_evaluable" : "completed";
}

export function versionMotor(result: SmileResult) {
  return `${SMILE_ENGINE_VERSION_PREFIX} · ${result.model}`;
}

/** JSON técnico guardado: sin imágenes embebidas. DI-213 lee `technical_result.result`. */
export function resultadoTecnico(payload: SmileAnalysisResponse) {
  const oral = payload.oral_analysis;
  return {
    result: payload.result,
    ...(oral ? { oral_analysis: { status: oral.status, model: oral.model, detections: oral.detections, limitations: oral.limitations } } : {}),
  };
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Decodifica la máscara superpuesta de Smile; descarta cualquier cosa que no sea un PNG acotado. */
export function bytesOverlay(dataUrl: string | undefined): Uint8Array | null {
  const prefix = "data:image/png;base64,";
  if (!dataUrl?.startsWith(prefix)) return null;
  const base64 = dataUrl.slice(prefix.length);
  if (!base64 || base64.length > Math.ceil(MAX_OVERLAY_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0)); } catch { return null; }
  if (bytes.length < PNG.length || bytes.length > MAX_OVERLAY_BYTES || PNG.some((value, i) => bytes[i] !== value)) return null;
  return bytes;
}

export function extensionImagen(mime: string) {
  return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
}

/** Rutas privadas: `{paciente}/{análisis}/…`, compatibles con las restricciones de `smile_analyses`. */
export function rutasAnalisis(patientId: string, analysisId: string, mime: string) {
  if (!UUID.test(patientId) || !UUID.test(analysisId)) throw new Error("SMILE_PATH_INVALID");
  const base = `${patientId.toLowerCase()}/${analysisId.toLowerCase()}`;
  return { original: `${base}/original.${extensionImagen(mime)}`, overlay: `${base}/overlay.png` };
}

export type EvaluacionGuardada = {
  id: string;
  analyzedAt: string;
  status: EstadoPersistido;
  engineVersion: string;
  result: SmileResult;
  originalPath: string | null;
  overlayPath: string | null;
  shares: { id: string; professionalId: string; expiresAt: string }[];
};

type Fila = {
  id: string; analyzed_at: string; status: string; engine_version: string; technical_result: unknown;
  original_object_path: string | null; overlay_object_path: string | null; deleted_at: string | null;
};
type FilaConcesion = { id: string; analysis_id: string; professional_id: string; expires_at: string; revoked_at: string | null };

/** Proyección de lectura: descarta filas retiradas o con JSON incompatible en lugar de inventar datos. */
export function proyectarHistorial(filas: Fila[], concesiones: FilaConcesion[], ahora = Date.now()): EvaluacionGuardada[] {
  return filas.flatMap(fila => {
    if (fila.deleted_at || (fila.status !== "completed" && fila.status !== "not_evaluable")) return [];
    const tecnico = fila.technical_result as { result?: unknown } | null;
    const result = tecnico && typeof tecnico === "object" ? tecnico.result : undefined;
    if (!isSmileResult(result)) return [];
    return [{
      id: fila.id, analyzedAt: fila.analyzed_at, status: fila.status, engineVersion: fila.engine_version, result,
      originalPath: fila.original_object_path, overlayPath: fila.overlay_object_path,
      shares: concesiones
        .filter(c => c.analysis_id === fila.id && !c.revoked_at && Date.parse(c.expires_at) > ahora)
        .map(c => ({ id: c.id, professionalId: c.professional_id, expiresAt: c.expires_at })),
    }];
  });
}

import type { VisionAccess } from "../autorizacion/vision-demo.ts";
import { decidePremiumVisionAuthorization } from "../premium-vision/authorization.ts";
import type { Plan } from "../planes/catalogo.ts";
import { proyectarAnalisis, type AnalisisMultimodelo } from "./contrato.ts";
import type { ConfiguracionMultimodelo } from "./configuracion.ts";
import { inspeccionarImagen, MAX_BYTES_MULTIMODELO } from "./imagen.ts";
import type { ResultadoProveedor } from "./proveedor.ts";

import { CABECERA_CONSENTIMIENTO, CONSENTIMIENTO_MULTIMODELO } from "./constantes.ts";

export { CABECERA_CONSENTIMIENTO, CONSENTIMIENTO_MULTIMODELO };
export const FUNCION_MULTIMODELO = "premium_multimodel_analysis" as const;

export type DependenciasMultimodelo = {
  autenticar(headers: Headers): Promise<VisionAccess>;
  tokenDe(request: Request): string | null;
  leerPlan(token: string): Promise<Plan>;
  funcionHabilitada(plan: Plan): boolean;
  configuracion(): ConfiguracionMultimodelo;
  consumirLimite(userId: string): Promise<{ allowed: true } | { allowed: false; status: 429 | 503; retryAfter?: number }>;
  analizar(cfg: Extract<ConfiguracionMultimodelo, { habilitado: true }>, imagen: Parameters<typeof proyectarAnalisis>[1] & { bytes: Uint8Array; mime: "image/jpeg" | "image/png" | "image/webp" }): Promise<ResultadoProveedor>;
  estadoServicio(cfg: Extract<ConfiguracionMultimodelo, { habilitado: true }>): Promise<"listo" | "no_aprobado" | "no_disponible">;
};

const MENSAJES: Record<string, string> = {
  AUTH_REQUIRED: "Inicia sesión para usar el análisis Premium.",
  ACCESS_DENIED: "Tu cuenta no tiene acceso a esta función.",
  AUTH_UNAVAILABLE: "No pudimos verificar tu sesión. Inténtalo en unos minutos.",
  PREMIUM_REQUIRED: "El análisis multimodelo está incluido en el plan Premium.",
  FEATURE_NOT_ENABLED: "El análisis multimodelo no está habilitado en este entorno.",
  PROCESSING_CONSENT_REQUIRED: "Acepta el procesamiento temporal de la fotografía para continuar.",
  CONSENT_UNAVAILABLE: "No pudimos registrar tu consentimiento. Inténtalo de nuevo.",
  RATE_LIMITED: "Has alcanzado el límite temporal de análisis. Inténtalo más tarde.",
  RATE_UNAVAILABLE: "El análisis no está disponible temporalmente.",
  REQUEST_TOO_LARGE: "La fotografía supera 8 MB.",
  IMAGE_MISSING: "Selecciona una fotografía.",
  IMAGE_EMPTY: "La fotografía está vacía.",
  IMAGE_TOO_LARGE: "La fotografía supera 8 MB.",
  IMAGE_TYPE_UNSUPPORTED: "Solo se admiten fotografías JPG, PNG o WebP.",
  IMAGE_DIMENSIONS_INVALID: "La fotografía debe medir entre 256 y 4096 píxeles por lado.",
  PROVIDER_UNAVAILABLE: "El servicio de modelos no está disponible ahora. Si acaba de iniciarse, espera un minuto y reintenta.",
  PROVIDER_TIMEOUT: "El servicio de modelos tardó demasiado. Reintenta en un minuto.",
  PROVIDER_REJECTED: "El servicio de modelos rechazó la solicitud.",
  PROVIDER_INVALID_RESPONSE: "El servicio de modelos devolvió un resultado incompatible y se descartó.",
  SERVICE_NOT_APPROVED: "El servicio de modelos todavía no permite excluir DentaLesionSeg, cuya licencia está pendiente. El análisis queda en pausa hasta que se actualice.",
};

const ESTADO_FALLO: Record<string, number> = {
  PROVIDER_UNAVAILABLE: 503, PROVIDER_TIMEOUT: 504, PROVIDER_REJECTED: 502, PROVIDER_INVALID_RESPONSE: 502, SERVICE_NOT_APPROVED: 503,
};

function json(cuerpo: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(cuerpo, { status, headers: { "Cache-Control": "no-store", ...extra } });
}
const fallo = (codigo: string, status: number, extra: Record<string, string> = {}) =>
  json({ code: codigo, detail: MENSAJES[codigo] ?? "No se pudo completar el análisis." }, status, extra);

/** Identidad + plan Premium + función, en el mismo orden que la política Premium existente. */
async function autorizar(request: Request, deps: DependenciasMultimodelo, consentimiento: string | null) {
  const identidad = await deps.autenticar(request.headers);
  if (!identidad.allowed) return identidad;
  const token = deps.tokenDe(request);
  if (!token) return { allowed: false as const, status: 401 as const, code: "AUTH_REQUIRED" as const };
  let plan: Plan;
  try {
    plan = await deps.leerPlan(token);
  } catch {
    return decidePremiumVisionAuthorization({ identity: identidad, plan: null, featureEnabled: false, consent: null, dependencyUnavailable: "plan" });
  }
  return decidePremiumVisionAuthorization({
    identity: identidad, plan, featureEnabled: deps.funcionHabilitada(plan) && deps.configuracion().habilitado,
    consent: consentimiento === CONSENTIMIENTO_MULTIMODELO
      ? { granted: true, scope: "temporary_premium_evaluation", version: CONSENTIMIENTO_MULTIMODELO, source: "request_acknowledgement", consentId: null }
      : { granted: false, reason: "missing" },
  });
}

/** GET: indica al portal si puede ofrecer el análisis, sin enviar ninguna imagen. */
export async function consultarDisponibilidad(request: Request, deps: DependenciasMultimodelo) {
  const acceso = await autorizar(request, deps, CONSENTIMIENTO_MULTIMODELO);
  if (!acceso.allowed) {
    if (acceso.status === 401) return fallo(acceso.code, 401);
    return json({ disponible: false, motivo: acceso.code });
  }
  const cfg = deps.configuracion();
  if (!cfg.habilitado) return json({ disponible: false, motivo: "FEATURE_NOT_ENABLED" });
  const servicio = await deps.estadoServicio(cfg);
  return json({
    disponible: servicio === "listo",
    motivo: servicio === "listo" ? null : servicio === "no_aprobado" ? "SERVICE_NOT_APPROVED" : "PROVIDER_UNAVAILABLE",
    modulos: cfg.modulos,
  });
}

/** POST: análisis temporal. La fotografía no se guarda; el resultado solo se devuelve al paciente. */
export async function solicitarAnalisis(request: Request, deps: DependenciasMultimodelo) {
  if (new URL(request.url).search) return fallo("PROVIDER_REJECTED", 400);
  const acceso = await autorizar(request, deps, request.headers.get(CABECERA_CONSENTIMIENTO));
  if (!acceso.allowed) return fallo(acceso.code, acceso.status);
  const cfg = deps.configuracion();
  if (!cfg.habilitado) return fallo("FEATURE_NOT_ENABLED", 503);

  const limite = await deps.consumirLimite(acceso.userId);
  if (!limite.allowed) {
    return limite.status === 429
      ? fallo("RATE_LIMITED", 429, limite.retryAfter ? { "Retry-After": String(limite.retryAfter) } : {})
      : fallo("RATE_UNAVAILABLE", 503);
  }

  const declarado = Number(request.headers.get("content-length") ?? "0");
  if (declarado > MAX_BYTES_MULTIMODELO + 64 * 1024) return fallo("REQUEST_TOO_LARGE", 413);
  let archivo: FormDataEntryValue | null;
  try {
    const form = await request.formData();
    if ([...form.keys()].some(k => k !== "image")) return fallo("IMAGE_MISSING", 422);
    archivo = form.get("image");
  } catch {
    return fallo("IMAGE_MISSING", 422);
  }
  if (!(archivo instanceof File)) return fallo("IMAGE_MISSING", 422);
  if (archivo.size > MAX_BYTES_MULTIMODELO) return fallo("IMAGE_TOO_LARGE", 413);
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const info = inspeccionarImagen(bytes);
  if (typeof info === "string") return fallo(info, info === "IMAGE_TOO_LARGE" ? 413 : info === "IMAGE_TYPE_UNSUPPORTED" ? 415 : 422);

  const resultado = await deps.analizar(cfg, { bytes, mime: info.mime, ancho: info.ancho, alto: info.alto });
  if (!resultado.ok) {
    const codigo = resultado.fallo === "REMOTE_LESIONSEG_ENABLED" ? "SERVICE_NOT_APPROVED" : resultado.fallo;
    return fallo(codigo, ESTADO_FALLO[codigo] ?? 502);
  }
  const analisis: AnalisisMultimodelo = {
    ...proyectarAnalisis(resultado.respuesta, { ancho: info.ancho, alto: info.alto }, cfg.modulos),
    garantiaLesionSeg: resultado.politica,
  };
  return json({ analisis });
}

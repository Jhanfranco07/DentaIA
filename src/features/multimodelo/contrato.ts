import {
  PREMIUM_VISION_CATEGORY_LABELS,
  PREMIUM_VISION_PROVIDER_ID,
  PREMIUM_VISION_SCHEMA_VERSION,
  type PremiumVisionCategory,
  type PremiumVisionResult,
} from "../premium-vision/contract.ts";

/**
 * Contrato del servicio DentaIA Kids ML (OpenAPI 1.0.0 desplegado) y proyección
 * saneada que DentaIA expone al navegador. El navegador nunca recibe la respuesta
 * cruda: solo `dentaia.multimodel-analysis.v1`.
 */
export const MULTIMODELO_SCHEMA = "dentaia.multimodel-analysis.v1" as const;
export const MODULOS_MULTIMODELO = ["quality", "toothseg", "detect", "fdi", "depth"] as const;
export type ModuloMultimodelo = typeof MODULOS_MULTIMODELO[number];
export type ModulosActivos = Readonly<Record<ModuloMultimodelo, boolean>>;

const MAX_INSTANCIAS = 64;
const MAX_DETECCIONES = 100;
const MAX_MASCARA_B64 = 96 * 1024;
const ESTADOS_ANALISIS = ["complete", "partial", "quality_rejected", "error"] as const;
const ESTADOS_CALIDAD = ["accepted", "rejected", "uncertain"] as const;
const FDI = /^[1-8][1-8]$/;
/** Piezas permanentes (adulto). Las temporales 51-85 no se aceptan: el modelo se entrenó con dentición adulta. */
const FDI_PERMANENTE = /^[1-4][1-8]$/;

type Registro = Record<string, unknown>;
const esRegistro = (v: unknown): v is Registro => typeof v === "object" && v !== null && !Array.isArray(v);
const finito = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const probabilidad = (v: unknown): v is number => finito(v) && v >= 0 && v <= 1;
const texto = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const textoONulo = (v: unknown, max = 200) => v === null || texto(v, max);
const listaTextos = (v: unknown, maxItems: number, max = 200): v is string[] =>
  Array.isArray(v) && v.length <= maxItems && v.every(item => texto(item, max));
const caja = (v: unknown): v is [number, number, number, number] =>
  Array.isArray(v) && v.length === 4 && v.every(finito) && v[0] < v[2] && v[1] < v[3];

export type RespuestaKidsMl = {
  schema_version: string;
  run_id: string;
  analysis_status: typeof ESTADOS_ANALISIS[number];
  quality: {
    rules_acceptable: boolean;
    neural_acceptable: boolean | null;
    quality_status: typeof ESTADOS_CALIDAD[number];
    quality_disagreement?: boolean;
    acceptance_probability?: number | null;
    prediction_confidence?: number | null;
    rejection_reasons?: string[];
  };
  dental_instances: Array<{
    instance_id: number; bbox: [number, number, number, number]; score: number;
    fdi?: string | null; fdi_candidates?: string[]; arch?: string | null; arch_position?: number | null;
    review_status?: string; mask_thumbnail_b64?: string | null;
  }>;
  detections: Array<{ instance_id: number; bbox: [number, number, number, number]; score: number; class_id: number; class_name: string }>;
  lesion_findings: unknown[];
  spatial_associations: Array<{ finding_id: string; label: string | null; source: string; tooth_instance_id: number | null; association_type: string }>;
  fdi_summary: { total_assigned: number; total_ambiguous: number; total_null: number; dentition_detected: string | null };
  depth_available: boolean;
  partial_result: boolean;
  errors: Record<string, string>;
  model_versions: Array<{ module: string; enabled: boolean; run_id: string | null; sha256_prefix: string | null; checkpoint_name: string | null }>;
  analysis_limitations?: string[];
  professional_review_required?: boolean;
  processing_time_ms?: Record<string, number>;
  /** Solo con la extensión de selección de modelos: lo que realmente se ejecutó. */
  executed_modules?: string[];
  skipped_modules?: Record<string, string>;
};

function calidadValida(v: unknown): v is RespuestaKidsMl["quality"] {
  if (!esRegistro(v)) return false;
  return typeof v.rules_acceptable === "boolean"
    && (v.neural_acceptable === null || v.neural_acceptable === undefined || typeof v.neural_acceptable === "boolean")
    && ESTADOS_CALIDAD.includes(v.quality_status as never)
    && (v.quality_disagreement === undefined || typeof v.quality_disagreement === "boolean")
    && (v.acceptance_probability == null || probabilidad(v.acceptance_probability))
    && (v.prediction_confidence == null || probabilidad(v.prediction_confidence))
    && (v.rejection_reasons === undefined || listaTextos(v.rejection_reasons, 20, 60));
}

function instanciaValida(v: unknown) {
  return esRegistro(v) && Number.isInteger(v.instance_id) && caja(v.bbox) && probabilidad(v.score)
    && (v.category === undefined || v.category === "tooth")
    && (v.fdi === undefined || v.fdi === null || (typeof v.fdi === "string" && FDI.test(v.fdi)))
    && (v.fdi_candidates === undefined || (Array.isArray(v.fdi_candidates) && v.fdi_candidates.length <= 8
      && v.fdi_candidates.every(c => typeof c === "string" && FDI.test(c))))
    && (v.arch === undefined || textoONulo(v.arch, 20))
    && (v.arch_position === undefined || v.arch_position === null || Number.isInteger(v.arch_position))
    && (v.review_status === undefined || texto(v.review_status, 60))
    && (v.mask_thumbnail_b64 === undefined || v.mask_thumbnail_b64 === null || typeof v.mask_thumbnail_b64 === "string");
}

function deteccionValida(v: unknown) {
  return esRegistro(v) && Number.isInteger(v.instance_id) && caja(v.bbox) && probabilidad(v.score)
    && Number.isInteger(v.class_id) && texto(v.class_name, 60)
    && (v.review_status === undefined || texto(v.review_status, 60));
}

function asociacionValida(v: unknown) {
  return esRegistro(v) && texto(v.finding_id, 80) && textoONulo(v.label, 80) && texto(v.source, 40)
    && (v.tooth_instance_id === null || Number.isInteger(v.tooth_instance_id)) && texto(v.association_type, 40);
}

function versionValida(v: unknown) {
  return esRegistro(v) && texto(v.module, 40) && typeof v.enabled === "boolean"
    && textoONulo(v.run_id, 80) && (v.sha256_prefix === null || (typeof v.sha256_prefix === "string" && /^[a-f0-9]{8,64}$/.test(v.sha256_prefix)))
    && textoONulo(v.checkpoint_name, 120);
}

/** Validación estricta de la respuesta remota. Un HTTP 200 con forma inesperada se trata como error. */
export function esRespuestaKidsMl(v: unknown): v is RespuestaKidsMl {
  if (!esRegistro(v) || !texto(v.run_id, 80) || !texto(v.schema_version ?? "1.0", 10)) return false;
  if (!ESTADOS_ANALISIS.includes(v.analysis_status as never) || !calidadValida(v.quality)) return false;
  if (!Array.isArray(v.dental_instances) || v.dental_instances.length > 256 || !v.dental_instances.every(instanciaValida)) return false;
  if (!Array.isArray(v.detections) || v.detections.length > 300 || !v.detections.every(deteccionValida)) return false;
  if (!Array.isArray(v.lesion_findings) || v.lesion_findings.length > 300) return false;
  if (!Array.isArray(v.spatial_associations) || v.spatial_associations.length > 600 || !v.spatial_associations.every(asociacionValida)) return false;
  const fdi = v.fdi_summary;
  if (!esRegistro(fdi) || ![fdi.total_assigned, fdi.total_ambiguous, fdi.total_null].every(n => Number.isInteger(n) && Number(n) >= 0)
    || !textoONulo(fdi.dentition_detected, 40)) return false;
  if (typeof v.depth_available !== "boolean" || typeof v.partial_result !== "boolean") return false;
  if (!esRegistro(v.errors) || Object.keys(v.errors).length > 20 || !Object.values(v.errors).every(e => typeof e === "string")) return false;
  if (!Array.isArray(v.model_versions) || v.model_versions.length > 20 || !v.model_versions.every(versionValida)) return false;
  if (v.analysis_limitations !== undefined && !listaTextos(v.analysis_limitations, 20, 300)) return false;
  if (v.processing_time_ms !== undefined && (!esRegistro(v.processing_time_ms) || Object.keys(v.processing_time_ms).length > 30
    || !Object.values(v.processing_time_ms).every(finito))) return false;
  if (v.executed_modules !== undefined && !listaTextos(v.executed_modules, 20, 40)) return false;
  if (v.skipped_modules !== undefined && (!esRegistro(v.skipped_modules) || Object.keys(v.skipped_modules).length > 20
    || !Object.values(v.skipped_modules).every(x => texto(x, 60)))) return false;
  return v.professional_review_required === undefined || typeof v.professional_review_required === "boolean";
}

export type ManifiestoModelos = {
  models: RespuestaKidsMl["model_versions"];
  deployment_profile?: string | null;
  capabilities?: { module_selection?: boolean };
};

export function esManifiestoModelos(v: unknown): v is ManifiestoModelos {
  return esRegistro(v) && Array.isArray(v.models) && v.models.length <= 20 && v.models.every(versionValida)
    && (v.deployment_profile === undefined || textoONulo(v.deployment_profile, 40))
    && (v.capabilities === undefined || (esRegistro(v.capabilities)
      && (v.capabilities.module_selection === undefined || typeof v.capabilities.module_selection === "boolean")));
}

/** LesionSeg debe estar deshabilitado: licencia del dataset no verificada. */
export function lesionSegHabilitado(modelos: RespuestaKidsMl["model_versions"]) {
  return modelos.some(m => m.module === "dentalesionseg" && m.enabled);
}

/** El servicio admite `request_data.modules` (extensión propuesta, retrocompatible). */
export function soportaSeleccionModulos(m: ManifiestoModelos) {
  return m.capabilities?.module_selection === true;
}

/** Nombres de módulo del servicio para cada modelo que DentaIA puede pedir. LesionSeg y Depth nunca se piden. */
export const MODULO_REMOTO = { quality: "dentaquality", toothseg: "dentatoothseg", detect: "dentadetect", fdi: "dentafdi" } as const;
export type ModeloSolicitable = keyof typeof MODULO_REMOTO;
export const MODELOS_SOLICITABLES = Object.keys(MODULO_REMOTO) as ModeloSolicitable[];

export function modulosSolicitados(activos: ModulosActivos): string[] {
  return MODELOS_SOLICITABLES.filter(m => activos[m]).map(m => MODULO_REMOTO[m]);
}

/**
 * Política de ejecución: decide si se puede llamar al servicio garantizando que LesionSeg NO se ejecute.
 * - LesionSeg apagado en el servidor: se puede llamar sin selección.
 * - LesionSeg encendido pero el servidor admite selección: se llama pidiendo solo los modelos autorizados.
 * - LesionSeg encendido sin selección: no se llama (se ejecutaría con la foto del paciente).
 */
export function politicaEjecucion(m: ManifiestoModelos): "sin_lesionseg" | "con_seleccion" | "bloqueado" {
  if (soportaSeleccionModulos(m)) return "con_seleccion";
  return lesionSegHabilitado(m.models) ? "bloqueado" : "sin_lesionseg";
}

/** Orígenes que identifican a DentaDetect (RF-DETR) en las asociaciones y hallazgos del servicio. */
const ORIGENES_DETECT = new Set(["rfdetr", "dentadetect"]);

/**
 * Con LesionSeg apagado, el servicio replica cada detección de RF-DETR en `lesion_findings`
 * (`source: "rfdetr"`, `finding_id: "det_<instance_id>"`, misma caja, clase y puntuación).
 * Solo se admite esa copia exacta. Cualquier otra entrada (por ejemplo, de LesionSeg) invalida la respuesta.
 */
function esCopiaDeDeteccion(v: unknown, detecciones: RespuestaKidsMl["detections"]) {
  if (!esRegistro(v) || v.source !== "rfdetr" || typeof v.finding_id !== "string" || !Array.isArray(v.bbox)) return false;
  if (v.area_px !== null && v.area_px !== undefined) return false;
  if (Object.keys(v).some(k => !["finding_id", "source", "lesion_class", "bbox", "score", "area_px", "review_status"].includes(k))) return false;
  const d = detecciones.find(x => `det_${x.instance_id}` === v.finding_id);
  const bbox = v.bbox as unknown[];
  return d !== undefined && v.lesion_class === d.class_name && v.score === d.score
    && bbox.length === 4 && d.bbox.every((n, i) => bbox[i] === n);
}

/** Comprueba en la respuesta que LesionSeg no se ejecutó (y que no se ejecutó nada no solicitado, si hubo selección). */
export function respuestaSinLesionSeg(r: RespuestaKidsMl, politica: "sin_lesionseg" | "con_seleccion", solicitados: string[]) {
  if (!r.lesion_findings.every(h => esCopiaDeDeteccion(h, r.detections))) return false;
  if (r.processing_time_ms && Object.hasOwn(r.processing_time_ms, "dentalesionseg")) return false;
  if (!r.spatial_associations.every(a => ORIGENES_DETECT.has(a.source))) return false;
  if (politica === "sin_lesionseg") return !lesionSegHabilitado(r.model_versions);
  // Con selección, el servidor debe declarar lo ejecutado y no exceder lo pedido.
  if (!r.executed_modules) return false;
  const permitidos = new Set([...solicitados, "dentaquality_rules", "dentaquality_nn", "spatial_association"]);
  return r.executed_modules.every(m => permitidos.has(m));
}

// ---------------------------------------------------------------------------
// Proyección DentaIA
// ---------------------------------------------------------------------------

export type Caja = { x1: number; y1: number; x2: number; y2: number };
export type DienteSegmentado = {
  id: number;
  caja: Caja;
  confianza: number;
  mascara: string | null;
  /** Nunca es una asignación confirmada. Solo se rellena si el motor dio un único candidato permanente. */
  fdiPropuesto: string | null;
  candidatosFdi: string[];
  ambiguo: boolean;
  arcada: "superior" | "inferior" | null;
};
export type HallazgoLocalizado = {
  id: number;
  categoria: PremiumVisionCategory;
  etiqueta: string;
  caja: Caja;
  confianza: number;
  dienteRelacionado: number | null;
};
/**
 * Estado de cada modelo en un análisis:
 * - ok: se ejecutó y su salida se muestra.
 * - fallo: el servicio informó un error en ese modelo.
 * - no_solicitado: apagado por los interruptores de DentaIA (no se pidió).
 * - no_disponible: el servicio lo tiene deshabilitado.
 * - omitido_por_calidad: no se muestra porque la foto no superó (o no pudo verificar) el control de calidad.
 * - requiere_segmentacion: FDI sin segmentación válida de dientes.
 */
export type EstadoModelo = "ok" | "fallo" | "no_solicitado" | "no_disponible" | "omitido_por_calidad" | "requiere_segmentacion";

export type AnalisisMultimodelo = {
  schema_version: typeof MULTIMODELO_SCHEMA;
  ejecucion: string;
  estado: "completo" | "parcial" | "calidad_rechazada" | "error";
  imagen: { ancho: number; alto: number };
  modelos: Record<ModeloSolicitable, EstadoModelo>;
  calidad: {
    estado: "aceptada" | "rechazada" | "incierta" | "no_evaluada";
    confianza: number | null;
    desacuerdo: boolean;
    motivos: string[];
  };
  dientes: DienteSegmentado[];
  hallazgos: HallazgoLocalizado[];
  fdi: { asignados: number; ambiguos: number; sinAsignar: number; denticion: string | null };
  profundidadDisponible: false;
  /** Modelos que DentaIA nunca ejecuta: LesionSeg (licencia pendiente) y Depth (fuera de alcance). */
  excluidos: ["lesionseg", "depth"];
  versiones: Array<{ modulo: string; ejecucion: string | null; sha256: string | null; checkpoint: string | null }>;
  limitaciones: string[];
  revision: "pendiente_revision_profesional";
  /** Cómo se garantizó que LesionSeg no se ejecutara: servidor sin LesionSeg o selección por solicitud. */
  garantiaLesionSeg?: "sin_lesionseg" | "con_seleccion";
};

const MOTIVOS: Record<string, string> = {
  blurry: "La foto está desenfocada.",
  underexposed: "La foto está oscura.",
  overexposed: "La foto tiene demasiada luz.",
  low_contrast: "Hay poco contraste entre dientes y encías.",
  low_resolution: "La resolución es baja.",
  glare: "Hay reflejos fuertes.",
  occluded: "Algo tapa parte de los dientes.",
  not_intraoral: "No parece una foto intraoral.",
};

const LIMITACIONES_BASE = [
  "Orientación generada a partir de una fotografía: no es un diagnóstico.",
  "Todos los resultados requieren revisión de un odontólogo antes de cualquier uso clínico.",
  "Los modelos se entrenaron con dentición adulta; no se ha validado en niños.",
  "Sin validación clínica: la segmentación y los números de pieza (FDI) son solo candidatos.",
];

const limitar = (n: number, max: number) => Math.min(Math.max(n, 0), max);
const redondear = (n: number) => Math.round(n * 10) / 10;

function cajaEnImagen(b: [number, number, number, number], ancho: number, alto: number): Caja | null {
  // Tolerancia de 2 px por redondeos del servicio; fuera de eso se descarta.
  if (b[0] < -2 || b[1] < -2 || b[2] > ancho + 2 || b[3] > alto + 2) return null;
  const c = { x1: redondear(limitar(b[0], ancho)), y1: redondear(limitar(b[1], alto)), x2: redondear(limitar(b[2], ancho)), y2: redondear(limitar(b[3], alto)) };
  return c.x2 - c.x1 >= 1 && c.y2 - c.y1 >= 1 ? c : null;
}

/** Solo miniaturas PNG en base64, de tamaño acotado. Cualquier otra cosa se descarta. */
export function mascaraSegura(v: string | null | undefined): string | null {
  if (typeof v !== "string" || v.length === 0 || v.length > MAX_MASCARA_B64) return null;
  const limpio = v.startsWith("data:image/png;base64,") ? v.slice(22) : v;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(limpio) || !limpio.startsWith("iVBORw0KGgo")) return null;
  return `data:image/png;base64,${limpio}`;
}

function arcada(v: string | null | undefined): DienteSegmentado["arcada"] {
  if (v === "upper" || v === "maxillary") return "superior";
  if (v === "lower" || v === "mandibular") return "inferior";
  return null;
}

function fdiDiente(fdi: string | null | undefined, candidatos: string[] | undefined) {
  const permanentes = [...new Set((candidatos ?? []).filter(c => FDI_PERMANENTE.test(c)))].slice(0, 4);
  const propio = typeof fdi === "string" && FDI_PERMANENTE.test(fdi) ? fdi : null;
  const unicos = [...new Set([...(propio ? [propio] : []), ...permanentes])];
  // El servicio puede dudar entre una pieza temporal y una permanente (p. ej. 51 o 11): eso también es ambigüedad.
  const todos = new Set([...(typeof fdi === "string" && FDI.test(fdi) ? [fdi] : []), ...(candidatos ?? []).filter(c => FDI.test(c))]);
  // Ambigüedad: más de un candidato, o el servicio no asignó. Nunca se elige uno automáticamente.
  if (unicos.length === 1 && propio && todos.size === 1) return { fdiPropuesto: propio, candidatosFdi: unicos, ambiguo: false };
  return { fdiPropuesto: null, candidatosFdi: unicos, ambiguo: unicos.length > 1 || todos.size > 1 };
}

const SIN_FDI = { fdiPropuesto: null, candidatosFdi: [] as string[], ambiguo: false };

/**
 * Convierte la respuesta remota en la proyección DentaIA con resultados parciales seguros:
 * - La calidad es el filtro previo: si se rechaza o no se pudo verificar con las reglas, no se muestra nada más.
 * - Si la red neuronal de calidad falla pero las reglas aceptan, se continúa con aviso.
 * - Segmentación y detección son independientes: el fallo de una no oculta la otra.
 * - FDI depende de la segmentación; las relaciones diente-hallazgo dependen de la asociación espacial.
 * - LesionSeg y Depth nunca se proyectan. Nunca se confirma un número de pieza.
 */
export function proyectarAnalisis(
  r: RespuestaKidsMl,
  imagen: { ancho: number; alto: number },
  activos: ModulosActivos,
): AnalisisMultimodelo {
  const limitaciones = [...LIMITACIONES_BASE];
  const conError = (...m: string[]) => m.some(x => Object.hasOwn(r.errors, x));
  const deshabilitado = (m: string) => r.model_versions.some(v => v.module === m && !v.enabled)
    || (r.skipped_modules?.[m] !== undefined && r.skipped_modules[m] !== "not_requested");
  const errorGlobal = r.analysis_status === "error";

  // Control de calidad.
  const reglasFallaron = conError("dentaquality_rules", "dentaquality");
  const redFallo = conError("dentaquality_nn") || r.quality.neural_acceptable === null || r.quality.neural_acceptable === undefined;
  const rechazada = r.analysis_status === "quality_rejected" || r.quality.quality_status === "rejected" || !r.quality.rules_acceptable;
  const verificada = !reglasFallaron && !errorGlobal;
  const filtroSuperado = verificada && !rechazada;
  const calidad: AnalisisMultimodelo["calidad"] = {
    estado: !verificada ? "no_evaluada" : rechazada ? "rechazada" : r.quality.quality_status === "accepted" && !redFallo ? "aceptada" : "incierta",
    confianza: r.quality.prediction_confidence ?? null,
    desacuerdo: r.quality.quality_disagreement === true,
    motivos: (r.quality.rejection_reasons ?? []).map(m => MOTIVOS[m]).filter((m): m is string => Boolean(m)).slice(0, 6),
  };
  if (verificada && redFallo && !rechazada) limitaciones.push("El modelo de calidad no respondió; la foto se validó solo con reglas.");
  if (calidad.desacuerdo) limitaciones.push("Las reglas de calidad y el modelo de calidad no coinciden: revisa la foto.");
  if (!verificada) limitaciones.push("No se pudo verificar la calidad de la foto, así que no se muestran más resultados.");

  const estadoDe = (modelo: "toothseg" | "detect", nombre: string): EstadoModelo => {
    if (!activos[modelo]) return "no_solicitado";
    if (deshabilitado(nombre)) return "no_disponible";
    if (!filtroSuperado) return "omitido_por_calidad";
    return conError(nombre) ? "fallo" : "ok";
  };
  const toothseg = estadoDe("toothseg", "dentatoothseg");
  const modelos: AnalisisMultimodelo["modelos"] = {
    quality: verificada ? "ok" : "fallo",
    toothseg,
    detect: estadoDe("detect", "dentadetect"),
    fdi: !activos.fdi ? "no_solicitado"
      : deshabilitado("dentafdi") ? "no_disponible"
        : !filtroSuperado ? "omitido_por_calidad"
          : toothseg !== "ok" ? "requiere_segmentacion"
            : conError("dentafdi") ? "fallo" : "ok",
  };

  let descartados = 0;
  const dientes: DienteSegmentado[] = modelos.toothseg !== "ok" ? [] : r.dental_instances.slice(0, MAX_INSTANCIAS).flatMap(d => {
    const c = cajaEnImagen(d.bbox, imagen.ancho, imagen.alto);
    if (!c) return [];
    const fdi = modelos.fdi === "ok" ? fdiDiente(d.fdi, d.fdi_candidates) : SIN_FDI;
    return [{ id: d.instance_id, caja: c, confianza: d.score, mascara: mascaraSegura(d.mask_thumbnail_b64), ...fdi, arcada: arcada(d.arch) }];
  });
  if (modelos.fdi === "ok" && r.dental_instances.some(d => typeof d.fdi === "string" && FDI.test(d.fdi) && !FDI_PERMANENTE.test(d.fdi))) {
    limitaciones.push("El motor de numeración propuso piezas temporales; DentaIA solo muestra números permanentes como candidatos sin confirmar.");
  }
  if (modelos.toothseg === "ok" && r.dental_instances.length > MAX_INSTANCIAS) limitaciones.push(`Solo se muestran ${MAX_INSTANCIAS} dientes segmentados.`);

  // Relaciones diente-hallazgo: solo si la asociación espacial funcionó y ambos modelos están bien.
  const relacion = new Map<string, number>();
  const ambosOk = modelos.toothseg === "ok" && modelos.detect === "ok";
  if (ambosOk && !conError("spatial_association")) {
    const ids = new Set(dientes.map(d => d.id));
    for (const a of r.spatial_associations) {
      if (ORIGENES_DETECT.has(a.source) && a.tooth_instance_id !== null && ids.has(a.tooth_instance_id)) relacion.set(a.finding_id, a.tooth_instance_id);
    }
  } else if (ambosOk) limitaciones.push("No se pudo relacionar cada hallazgo con un diente.");

  const hallazgos: HallazgoLocalizado[] = modelos.detect !== "ok" ? [] : r.detections.slice(0, MAX_DETECCIONES).flatMap(d => {
    const c = cajaEnImagen(d.bbox, imagen.ancho, imagen.alto);
    if (!c || !Object.hasOwn(PREMIUM_VISION_CATEGORY_LABELS, d.class_name)) { descartados += 1; return []; }
    const categoria = d.class_name as PremiumVisionCategory;
    const diente = relacion.get(String(d.instance_id)) ?? relacion.get(`det_${d.instance_id}`) ?? null;
    return [{ id: d.instance_id, categoria, etiqueta: PREMIUM_VISION_CATEGORY_LABELS[categoria], caja: c, confianza: d.score, dienteRelacionado: diente }];
  });
  if (descartados) limitaciones.push("Se descartaron hallazgos con categorías o coordenadas no reconocidas.");
  if (modelos.detect === "ok" && r.detections.length > MAX_DETECCIONES) limitaciones.push(`Solo se muestran ${MAX_DETECCIONES} hallazgos localizados.`);

  const incompletos = (Object.values(modelos) as EstadoModelo[]).some(e => e === "fallo" || e === "no_disponible" || e === "requiere_segmentacion");
  if (filtroSuperado && incompletos) limitaciones.push("Algunos modelos no respondieron o no están disponibles; se muestran los que funcionaron.");

  return {
    schema_version: MULTIMODELO_SCHEMA,
    ejecucion: r.run_id,
    estado: !verificada ? "error" : rechazada ? "calidad_rechazada" : incompletos || descartados > 0 || calidad.estado === "incierta" ? "parcial" : "completo",
    imagen,
    modelos,
    calidad,
    dientes,
    hallazgos,
    fdi: {
      asignados: dientes.filter(d => d.fdiPropuesto).length,
      ambiguos: dientes.filter(d => d.ambiguo).length,
      sinAsignar: dientes.filter(d => !d.fdiPropuesto).length,
      denticion: modelos.fdi === "ok" ? r.fdi_summary.dentition_detected : null,
    },
    profundidadDisponible: false,
    excluidos: ["lesionseg", "depth"],
    versiones: r.model_versions
      .filter(m => m.enabled && !["dentalesionseg", "dentadepth", "dentagrowth"].includes(m.module))
      .map(m => ({ modulo: m.module, ejecucion: m.run_id, sha256: m.sha256_prefix, checkpoint: m.checkpoint_name })),
    limitaciones: limitaciones.slice(0, 12),
    revision: "pendiente_revision_profesional",
  };
}

/**
 * Adaptador DentaDetect → contrato Premium existente (`dentaia.premium-vision-result.v1`) para DI-213/DI-214.
 * Devuelve null si DentaDetect no produjo un resultado utilizable: no se fabrican evaluaciones.
 */
export function aResultadoPremium(a: AnalisisMultimodelo, version: string | null): PremiumVisionResult | null {
  const mapa = Object.keys(PREMIUM_VISION_CATEGORY_LABELS) as PremiumVisionCategory[];
  const referencia = { width: Math.round(a.imagen.ancho), height: Math.round(a.imagen.alto) };
  const base = {
    schema_version: PREMIUM_VISION_SCHEMA_VERSION,
    provider: { id: PREMIUM_VISION_PROVIDER_ID, availability: "available" as const },
    model: { identifier: "dentaia-kids-ml/dentadetect", version, architecture: "RF-DETR Small" as const, weights_format: "pytorch" as const, input_width: 512 as const, input_height: 512 as const },
  };
  const limitaciones = a.limitaciones.slice(0, 20);
  if (a.estado === "calidad_rechazada") {
    return { ...base, evaluation: { status: "not_evaluable", reference_image: referencia,
      image_quality: { status: "not_evaluated", issues: a.calidad.motivos }, detections: [], limitations: limitaciones, error_code: null } };
  }
  if (a.modelos.detect !== "ok") return null;
  const detections = a.hallazgos.map(h => ({
    category: { original_label: h.categoria, label_es: PREMIUM_VISION_CATEGORY_LABELS[h.categoria], coco_category_id: mapa.indexOf(h.categoria) + 1, inference_class_index: mapa.indexOf(h.categoria) },
    confidence: h.confianza,
    bounding_box: { format: "xyxy" as const, coordinate_space: "reference_image_pixels" as const, origin: "top_left" as const,
      x_min: Math.min(h.caja.x1, referencia.width - 1), y_min: Math.min(h.caja.y1, referencia.height - 1),
      x_max: Math.min(h.caja.x2, referencia.width), y_max: Math.min(h.caja.y2, referencia.height) },
  }));
  const parcial = a.estado === "parcial";
  return { ...base, evaluation: {
    status: parcial ? "partially_evaluated" : detections.length ? "evaluated" : "evaluated_no_detections",
    reference_image: referencia,
    image_quality: { status: parcial || a.calidad.estado !== "aceptada" ? "review" : "adequate", issues: a.calidad.motivos },
    detections, limitations: limitaciones, error_code: null,
  } };
}

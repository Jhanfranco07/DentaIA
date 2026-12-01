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
  return v.professional_review_required === undefined || typeof v.professional_review_required === "boolean";
}

export type ManifiestoModelos = { models: RespuestaKidsMl["model_versions"]; deployment_profile: string | null };

export function esManifiestoModelos(v: unknown): v is ManifiestoModelos {
  return esRegistro(v) && Array.isArray(v.models) && v.models.length <= 20 && v.models.every(versionValida)
    && (v.deployment_profile === undefined || textoONulo(v.deployment_profile, 40));
}

/** LesionSeg debe estar deshabilitado: licencia del dataset no verificada. */
export function lesionSegHabilitado(modelos: RespuestaKidsMl["model_versions"]) {
  return modelos.some(m => m.module === "dentalesionseg" && m.enabled);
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
export type AnalisisMultimodelo = {
  schema_version: typeof MULTIMODELO_SCHEMA;
  ejecucion: string;
  estado: "completo" | "parcial" | "calidad_rechazada" | "error";
  imagen: { ancho: number; alto: number };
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
  modulosOmitidos: string[];
  versiones: Array<{ modulo: string; ejecucion: string | null; sha256: string | null; checkpoint: string | null }>;
  limitaciones: string[];
  revision: "pendiente_revision_profesional";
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
  // Ambigüedad: más de un candidato, o el servicio no asignó. Nunca se elige uno automáticamente.
  if (unicos.length === 1 && propio) return { fdiPropuesto: propio, candidatosFdi: unicos, ambiguo: false };
  return { fdiPropuesto: null, candidatosFdi: unicos, ambiguo: unicos.length > 1 };
}

/**
 * Convierte la respuesta remota en la proyección DentaIA:
 * - descarta LesionSeg y sus asociaciones (deshabilitado por licencia),
 * - si la calidad se rechaza, no muestra salidas posteriores aunque el servicio las haya calculado,
 * - respeta los módulos habilitados localmente,
 * - nunca confirma un número de pieza.
 */
export function proyectarAnalisis(
  r: RespuestaKidsMl,
  imagen: { ancho: number; alto: number },
  modulos: ModulosActivos,
): AnalisisMultimodelo {
  const omitidos = new Set<string>();
  if (r.lesion_findings.length || r.model_versions.some(m => m.module === "dentalesionseg" && m.enabled)) omitidos.add("lesionseg");
  if (r.depth_available || !modulos.depth) omitidos.add("depth");

  const rechazada = r.analysis_status === "quality_rejected" || r.quality.quality_status === "rejected";
  const calidad: AnalisisMultimodelo["calidad"] = modulos.quality ? {
    estado: r.quality.quality_status === "accepted" && !rechazada ? "aceptada" : rechazada ? "rechazada" : "incierta",
    confianza: r.quality.prediction_confidence ?? null,
    desacuerdo: r.quality.quality_disagreement === true,
    motivos: (r.quality.rejection_reasons ?? []).map(m => MOTIVOS[m]).filter((m): m is string => Boolean(m)).slice(0, 6),
  } : { estado: "no_evaluada", confianza: null, desacuerdo: false, motivos: [] };

  const errorRemoto = r.analysis_status === "error";
  const mostrar = !rechazada && !errorRemoto;
  const limitaciones = [...LIMITACIONES_BASE];

  let dientes: DienteSegmentado[] = [];
  if (mostrar && modulos.toothseg) {
    dientes = r.dental_instances.slice(0, MAX_INSTANCIAS).flatMap(d => {
      const c = cajaEnImagen(d.bbox, imagen.ancho, imagen.alto);
      if (!c) return [];
      const fdi = modulos.fdi ? fdiDiente(d.fdi, d.fdi_candidates) : { fdiPropuesto: null, candidatosFdi: [], ambiguo: false };
      return [{ id: d.instance_id, caja: c, confianza: d.score, mascara: mascaraSegura(d.mask_thumbnail_b64), ...fdi, arcada: arcada(d.arch) }];
    });
    if (r.dental_instances.length > MAX_INSTANCIAS) limitaciones.push(`Solo se muestran ${MAX_INSTANCIAS} dientes segmentados.`);
  } else if (!modulos.toothseg) omitidos.add("toothseg");
  if (!modulos.fdi) omitidos.add("fdi");

  const idsDientes = new Set(dientes.map(d => d.id));
  const relacion = new Map<string, number>();
  for (const a of r.spatial_associations) {
    if (a.source === "dentadetect" && a.tooth_instance_id !== null && idsDientes.has(a.tooth_instance_id)) relacion.set(a.finding_id, a.tooth_instance_id);
  }

  let hallazgos: HallazgoLocalizado[] = [];
  let descartados = 0;
  if (mostrar && modulos.detect) {
    hallazgos = r.detections.slice(0, MAX_DETECCIONES).flatMap(d => {
      const c = cajaEnImagen(d.bbox, imagen.ancho, imagen.alto);
      if (!c || !Object.hasOwn(PREMIUM_VISION_CATEGORY_LABELS, d.class_name)) { descartados += 1; return []; }
      const categoria = d.class_name as PremiumVisionCategory;
      const diente = relacion.get(String(d.instance_id)) ?? relacion.get(`det_${d.instance_id}`) ?? null;
      return [{ id: d.instance_id, categoria, etiqueta: PREMIUM_VISION_CATEGORY_LABELS[categoria], caja: c, confianza: d.score, dienteRelacionado: diente }];
    });
    if (descartados) limitaciones.push("Se descartaron hallazgos con categorías o coordenadas no reconocidas.");
    if (r.detections.length > MAX_DETECCIONES) limitaciones.push(`Solo se muestran ${MAX_DETECCIONES} hallazgos localizados.`);
  } else if (!modulos.detect) omitidos.add("detect");

  const errores = Object.keys(r.errors).filter(m => m !== "dentalesionseg" && m !== "dentadepth");
  const parcial = r.analysis_status === "partial" || r.partial_result || errores.length > 0 || descartados > 0;
  if (errores.length) limitaciones.push("Algunos modelos no respondieron; el resultado es parcial.");
  if (calidad.desacuerdo) limitaciones.push("Las reglas de calidad y el modelo de calidad no coinciden: revisa la foto.");

  return {
    schema_version: MULTIMODELO_SCHEMA,
    ejecucion: r.run_id,
    estado: errorRemoto ? "error" : rechazada ? "calidad_rechazada" : parcial ? "parcial" : "completo",
    imagen,
    calidad,
    dientes,
    hallazgos,
    fdi: {
      asignados: dientes.filter(d => d.fdiPropuesto).length,
      ambiguos: dientes.filter(d => d.ambiguo).length,
      sinAsignar: dientes.filter(d => !d.fdiPropuesto).length,
      denticion: mostrar && modulos.fdi ? r.fdi_summary.dentition_detected : null,
    },
    profundidadDisponible: false,
    modulosOmitidos: [...omitidos].sort(),
    versiones: r.model_versions
      .filter(m => m.enabled && m.module !== "dentalesionseg")
      .map(m => ({ modulo: m.module, ejecucion: m.run_id, sha256: m.sha256_prefix, checkpoint: m.checkpoint_name })),
    limitaciones: limitaciones.slice(0, 12),
    revision: "pendiente_revision_profesional",
  };
}

/**
 * Adaptador DentaDetect → contrato Premium existente (`dentaia.premium-vision-result.v1`).
 * Permite reutilizar el historial DI-214 y las observaciones del odontograma DI-213 sin tablas nuevas.
 * El checkpoint remoto comparte prefijo SHA-256 y nombre con el RF-DETR Premium auditado (DI-211).
 */
export function aResultadoPremium(a: AnalisisMultimodelo, version: string | null): PremiumVisionResult {
  const mapa = Object.keys(PREMIUM_VISION_CATEGORY_LABELS) as PremiumVisionCategory[];
  const evaluado = a.estado === "completo" || a.estado === "parcial";
  const limitaciones = a.limitaciones.slice(0, 20);
  const base = {
    schema_version: PREMIUM_VISION_SCHEMA_VERSION,
    provider: { id: PREMIUM_VISION_PROVIDER_ID, availability: "available" as const },
    model: { identifier: "dentaia-kids-ml/dentadetect", version, architecture: "RF-DETR Small" as const, weights_format: "pytorch" as const, input_width: 512 as const, input_height: 512 as const },
  };
  const referencia = { width: Math.round(a.imagen.ancho), height: Math.round(a.imagen.alto) };
  if (!evaluado) {
    return { ...base, evaluation: {
      status: a.estado === "error" ? "processing_error" : "not_evaluable", reference_image: referencia,
      image_quality: { status: "not_evaluated", issues: a.calidad.motivos }, detections: [], limitations: limitaciones,
      error_code: a.estado === "error" ? "KIDS_ML_ERROR" : null,
    } };
  }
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

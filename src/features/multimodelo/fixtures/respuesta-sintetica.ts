import type { RespuestaKidsMl } from "../contrato";

/** PNG 1×1 válido: sustituye a las miniaturas de máscara reales. */
export const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const versiones = (lesion: boolean): RespuestaKidsMl["model_versions"] => [
  { module: "dentatoothseg", enabled: true, run_id: "iop-v2-imagenet", sha256_prefix: "998143dc", checkpoint_name: "step-006200.pt" },
  { module: "dentalesionseg", enabled: lesion, run_id: "lesion-v1-imagenet", sha256_prefix: "c14f5a14", checkpoint_name: "epoch-0050.pt" },
  { module: "dentaquality_nn", enabled: true, run_id: "quality-v1-imagenet", sha256_prefix: "aafc5c71", checkpoint_name: "epoch-0025.pt" },
  { module: "dentadetect", enabled: true, run_id: "pretrained-rfdetr-small", sha256_prefix: "e45f9d6e", checkpoint_name: "checkpoint_best_ema.pth" },
  { module: "dentafdi", enabled: true, run_id: "rules-fdi-v1", sha256_prefix: null, checkpoint_name: null },
];

/** Respuesta sintética con la forma del OpenAPI desplegado: dientes, hallazgos, lesiones y asociaciones. */
export function respuestaSintetica(cambios: Partial<RespuestaKidsMl> = {}, lesionRemota = false): RespuestaKidsMl {
  return {
    schema_version: "1.0",
    run_id: "00000000-0000-4000-8000-000000000001",
    analysis_status: "complete",
    quality: { rules_acceptable: true, neural_acceptable: true, quality_status: "accepted", quality_disagreement: false, acceptance_probability: 0.97, prediction_confidence: 0.97, rejection_reasons: [] },
    dental_instances: [
      { instance_id: 0, bbox: [100, 100, 200, 260], score: 0.94, fdi: "11", fdi_candidates: ["11"], arch: "upper", arch_position: 1, review_status: "pending_professional_review", mask_thumbnail_b64: PNG_1X1 },
      { instance_id: 1, bbox: [210, 100, 300, 260], score: 0.91, fdi: null, fdi_candidates: ["21", "22"], arch: "upper", arch_position: 2, review_status: "pending_professional_review", mask_thumbnail_b64: "PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+" },
      { instance_id: 2, bbox: [310, 300, 400, 420], score: 0.88, fdi: "51", fdi_candidates: ["51"], arch: "lower", arch_position: 1, review_status: "pending_professional_review", mask_thumbnail_b64: null },
      { instance_id: 3, bbox: [900, 100, 1300, 260], score: 0.7, fdi: null, fdi_candidates: [], arch: null, arch_position: null, review_status: "pending_professional_review", mask_thumbnail_b64: null },
    ],
    detections: [
      { instance_id: 0, bbox: [120, 150, 180, 210], score: 0.81, class_id: 1, class_name: "caries" },
      { instance_id: 1, bbox: [220, 120, 290, 200], score: 0.66, class_id: 4, class_name: "tooth_discolation" },
    ],
    // Solo un servidor con LesionSeg activo y sin selección devuelve lesiones (comportamiento actual de Railway).
    lesion_findings: lesionRemota ? [{ finding_id: "les_0", source: "dentalesionseg", lesion_class: "caries", bbox: [10, 10, 50, 50], score: 0.9, area_px: 1600, review_status: "pending_professional_review" }] : [],
    spatial_associations: [
      { finding_id: "det_0", label: "caries", source: "dentadetect", tooth_instance_id: 0, association_type: "contained" },
      ...(lesionRemota ? [{ finding_id: "les_0", label: "caries", source: "dentalesionseg", tooth_instance_id: 1, association_type: "overlap" }] : []),
    ],
    processing_time_ms: { dentaquality_rules: 20, dentaquality_nn: 250, dentatoothseg: 1400, dentadetect: 950, ...(lesionRemota ? { dentalesionseg: 530 } : {}), spatial_association: 0, dentafdi: 0.1, total: 3150 },
    fdi_summary: { total_assigned: 2, total_ambiguous: 1, total_null: 1, dentition_detected: "permanent" },
    depth_available: false,
    partial_result: false,
    errors: {},
    model_versions: versiones(lesionRemota),
    analysis_limitations: ["No clinical or pediatric validation performed."],
    professional_review_required: true,
    ...cambios,
  };
}

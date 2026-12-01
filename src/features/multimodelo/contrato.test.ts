import { describe, expect, it } from "vitest";
import { assertPremiumVisionResult } from "../premium-vision/contract";
import { expedienteDto } from "../odontograma/dto";
import { observacionesPremium } from "../odontograma/observaciones";
import {
  aResultadoPremium, esManifiestoModelos, esRespuestaKidsMl, lesionSegHabilitado, mascaraSegura, modulosSolicitados,
  politicaEjecucion, proyectarAnalisis, respuestaSinLesionSeg, type ModulosActivos, type RespuestaKidsMl,
} from "./contrato";
import { categoriasCubiertasPorSmile, modelosSinResultado, porcentaje, separarHallazgos, textoFdi } from "./presentacion";
import { PNG_1X1, respuestaSintetica } from "./fixtures/respuesta-sintetica";
import realAceptada from "./fixtures/real-sintetica-aceptada.json";
import realRechazada from "./fixtures/real-sintetica-rechazada.json";
// Respuesta real de Railway (2026-12-01, LesionSeg apagado) para public/demo/cuidado-encias.jpg (dominio público).
import realRailway from "./fixtures/real-railway-sin-lesionseg.json";

const TODOS: ModulosActivos = { quality: true, toothseg: true, detect: true, fdi: true, depth: false };
const IMAGEN = { ancho: 1000, alto: 800 };
const SOLICITADOS = ["dentaquality", "dentatoothseg", "dentadetect", "dentafdi"];
/** Respuesta de un servidor con selección de modelos: LesionSeg no se ejecutó. */
const conSeleccion = (cambios: Partial<RespuestaKidsMl> = {}) => respuestaSintetica({
  lesion_findings: [],
  spatial_associations: [{ finding_id: "det_0", label: "caries", source: "dentadetect", tooth_instance_id: 0, association_type: "contained" }],
  processing_time_ms: { dentaquality_rules: 20, dentaquality_nn: 200, dentatoothseg: 1400, dentadetect: 900, spatial_association: 0, dentafdi: 0.1, total: 2600 },
  executed_modules: ["dentaquality_rules", "dentaquality_nn", "dentatoothseg", "dentadetect", "spatial_association", "dentafdi"],
  skipped_modules: { dentalesionseg: "not_requested", dentadepth: "not_requested" },
  ...cambios,
}, true);

describe("contrato remoto DentaIA Kids ML", () => {
  it("acepta las respuestas reales obtenidas del servicio desplegado con imágenes sintéticas", () => {
    expect(esRespuestaKidsMl(realAceptada)).toBe(true);
    expect(esRespuestaKidsMl(realRechazada)).toBe(true);
    expect(esRespuestaKidsMl(conSeleccion())).toBe(true);
  });

  it("rechaza respuestas incompletas o con forma inesperada aunque lleguen con HTTP 200", () => {
    const base = respuestaSintetica();
    expect(esRespuestaKidsMl({ ...base, quality: undefined })).toBe(false);
    expect(esRespuestaKidsMl({ ...base, analysis_status: "ok" })).toBe(false);
    expect(esRespuestaKidsMl({ ...base, dental_instances: [{ ...base.dental_instances[0], bbox: [10, 10, 5, 5] }] })).toBe(false);
    expect(esRespuestaKidsMl({ ...base, dental_instances: [{ ...base.dental_instances[0], score: 1.5 }] })).toBe(false);
    expect(esRespuestaKidsMl({ ...base, dental_instances: [{ ...base.dental_instances[0], fdi: "<script>" }] })).toBe(false);
    expect(esRespuestaKidsMl({ ...base, detections: "x" })).toBe(false);
    expect(esRespuestaKidsMl({ ...base, model_versions: [{ module: "x" }] })).toBe(false);
    expect(esRespuestaKidsMl({ ...base, executed_modules: "dentadetect" })).toBe(false);
    expect(esRespuestaKidsMl({ ...base, processing_time_ms: { total: "x" } })).toBe(false);
    expect(esRespuestaKidsMl(null)).toBe(false);
    expect(esRespuestaKidsMl({ detail: "Not authenticated" })).toBe(false);
  });
});

describe("política de ejecución: LesionSeg nunca se ejecuta para DentaIA", () => {
  const modelos = (lesion: boolean) => respuestaSintetica({}, lesion).model_versions;

  it("servidor actual (LesionSeg activo, sin selección): no se envía la foto", () => {
    const m = { deployment_profile: "deployment", models: modelos(true) };
    expect(esManifiestoModelos(m)).toBe(true);
    expect(lesionSegHabilitado(m.models)).toBe(true);
    expect(politicaEjecucion(m)).toBe("bloqueado");
  });

  it("servidor con LesionSeg apagado: se llama sin selección", () => {
    expect(politicaEjecucion({ models: modelos(false) })).toBe("sin_lesionseg");
  });

  it("servidor con selección de modelos: se llama aunque LesionSeg esté activo para otros clientes", () => {
    const m = { models: modelos(true), capabilities: { module_selection: true } };
    expect(esManifiestoModelos(m)).toBe(true);
    expect(politicaEjecucion(m)).toBe("con_seleccion");
    expect(esManifiestoModelos({ models: modelos(true), capabilities: { module_selection: "yes" } })).toBe(false);
  });

  it("solo se piden los modelos activados; LesionSeg y Depth nunca", () => {
    expect(modulosSolicitados(TODOS)).toEqual(SOLICITADOS);
    expect(modulosSolicitados({ ...TODOS, detect: false, fdi: false })).toEqual(["dentaquality", "dentatoothseg"]);
    expect(modulosSolicitados({ ...TODOS, depth: true })).not.toContain("dentadepth");
  });

  it("verifica en la respuesta que LesionSeg no se ejecutó", () => {
    expect(respuestaSinLesionSeg(conSeleccion(), "con_seleccion", SOLICITADOS)).toBe(true);
    // El servidor ignoró la selección (comportamiento actual): se detecta y se bloquea.
    expect(respuestaSinLesionSeg(respuestaSintetica({}, true), "con_seleccion", SOLICITADOS)).toBe(false);
    expect(respuestaSinLesionSeg(conSeleccion({ executed_modules: undefined }), "con_seleccion", SOLICITADOS)).toBe(false);
    expect(respuestaSinLesionSeg(conSeleccion({ executed_modules: [...SOLICITADOS, "dentalesionseg"] }), "con_seleccion", SOLICITADOS)).toBe(false);
    expect(respuestaSinLesionSeg(conSeleccion({ processing_time_ms: { dentalesionseg: 500 } }), "con_seleccion", SOLICITADOS)).toBe(false);
    expect(respuestaSinLesionSeg(conSeleccion({ executed_modules: ["dentaquality_rules", "dentadepth"] }), "con_seleccion", SOLICITADOS)).toBe(false);
    // Respuesta real del servicio actual: LesionSeg se ejecutó.
    expect(respuestaSinLesionSeg(realAceptada as RespuestaKidsMl, "sin_lesionseg", SOLICITADOS)).toBe(false);
    const sinLesion = respuestaSintetica({ lesion_findings: [], spatial_associations: [] }, false);
    expect(respuestaSinLesionSeg(sinLesion, "sin_lesionseg", SOLICITADOS)).toBe(true);
  });
});

describe("proyección DentaIA", () => {
  const a = proyectarAnalisis(conSeleccion(), IMAGEN, TODOS);

  it("análisis completo con los cuatro modelos y sin rastro de LesionSeg", () => {
    expect(a.estado).toBe("completo");
    expect(a.modelos).toEqual({ quality: "ok", toothseg: "ok", detect: "ok", fdi: "ok" });
    expect(a.excluidos).toEqual(["lesionseg", "depth"]);
    expect(a.versiones.map(v => v.modulo)).not.toContain("dentalesionseg");
  });

  it("nunca asigna automáticamente un número FDI ambiguo ni de dentición temporal", () => {
    const [d0, d1, d2] = a.dientes;
    expect(d0).toMatchObject({ fdiPropuesto: "11", ambiguo: false });
    expect(d1).toMatchObject({ fdiPropuesto: null, candidatosFdi: ["21", "22"], ambiguo: true });
    expect(d2).toMatchObject({ fdiPropuesto: null, candidatosFdi: [] });
    expect(textoFdi(d1)).toBe("Ambigua: 21 o 22");
    expect(a.revision).toBe("pendiente_revision_profesional");
  });

  it("valida máscaras y coordenadas: solo PNG acotado y cajas dentro de la imagen", () => {
    expect(a.dientes[0].mascara).toBe(`data:image/png;base64,${PNG_1X1}`);
    expect(a.dientes[1].mascara).toBeNull();
    expect(a.dientes.map(d => d.id)).not.toContain(3);
    expect(mascaraSegura("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(mascaraSegura("javascript:alert(1)")).toBeNull();
    expect(mascaraSegura("A".repeat(200_000))).toBeNull();
  });

  it("relaciona hallazgos con dientes solo mediante asociaciones de DentaDetect", () => {
    expect(a.hallazgos).toHaveLength(2);
    expect(a.hallazgos[0]).toMatchObject({ categoria: "caries", etiqueta: "Posibles signos de caries", dienteRelacionado: 0 });
    expect(a.hallazgos[1].dienteRelacionado).toBeNull();
    // Aun si llegaran lesiones (servidor sin selección y verificación omitida), nunca se proyectan.
    expect(JSON.stringify(proyectarAnalisis(respuestaSintetica({}, true), IMAGEN, TODOS))).not.toContain("les_0");
  });

  it("si la calidad se rechaza no muestra segmentación ni hallazgos aunque el servicio los calcule", () => {
    const r = proyectarAnalisis(conSeleccion({
      analysis_status: "quality_rejected",
      quality: { rules_acceptable: false, neural_acceptable: false, quality_status: "rejected", rejection_reasons: ["blurry", "underexposed", "desconocido"] },
    }), IMAGEN, TODOS);
    expect(r.estado).toBe("calidad_rechazada");
    expect(r.modelos).toEqual({ quality: "ok", toothseg: "omitido_por_calidad", detect: "omitido_por_calidad", fdi: "omitido_por_calidad" });
    expect(r.dientes).toEqual([]);
    expect(r.hallazgos).toEqual([]);
    expect(r.calidad.motivos).toEqual(["La foto está desenfocada.", "La foto está oscura."]);
    expect(proyectarAnalisis(realRechazada as never, { ancho: 1240, alto: 820 }, TODOS).estado).toBe("calidad_rechazada");
  });

  it("nunca presenta profundidad ni datos 3D", () => {
    expect(proyectarAnalisis(conSeleccion({ depth_available: true }), IMAGEN, TODOS).profundidadDisponible).toBe(false);
  });
});

describe("resultados parciales: cada modelo continúa si es seguro", () => {
  it("falla la segmentación: la detección sigue; FDI queda sin datos previos", () => {
    const r = proyectarAnalisis(conSeleccion({ errors: { dentatoothseg: "timeout" } }), IMAGEN, TODOS);
    expect(r.estado).toBe("parcial");
    expect(r.modelos).toEqual({ quality: "ok", toothseg: "fallo", detect: "ok", fdi: "requiere_segmentacion" });
    expect(r.dientes).toEqual([]);
    expect(r.hallazgos).toHaveLength(2);
    expect(r.hallazgos.every(h => h.dienteRelacionado === null)).toBe(true);
    expect(modelosSinResultado(r)).toEqual([
      "Segmentación de dientes (DentaToothSeg): no respondió",
      "Números de pieza FDI (DentaFDI): requiere la segmentación de dientes",
    ]);
  });

  it("falla la detección: dientes y FDI siguen", () => {
    const r = proyectarAnalisis(conSeleccion({ errors: { dentadetect: "cuda error" } }), IMAGEN, TODOS);
    expect(r.modelos).toMatchObject({ toothseg: "ok", detect: "fallo", fdi: "ok" });
    expect(r.dientes.length).toBeGreaterThan(0);
    expect(r.dientes[0].fdiPropuesto).toBe("11");
    expect(r.hallazgos).toEqual([]);
  });

  it("falla FDI: dientes sin número, hallazgos intactos", () => {
    const r = proyectarAnalisis(conSeleccion({ errors: { dentafdi: "rules error" } }), IMAGEN, TODOS);
    expect(r.modelos).toMatchObject({ toothseg: "ok", detect: "ok", fdi: "fallo" });
    expect(r.dientes.every(d => d.fdiPropuesto === null && d.candidatosFdi.length === 0)).toBe(true);
    expect(r.fdi.denticion).toBeNull();
  });

  it("falla la asociación espacial: se muestran dientes y hallazgos sin relacionarlos", () => {
    const r = proyectarAnalisis(conSeleccion({ errors: { spatial_association: "x" } }), IMAGEN, TODOS);
    expect(r.hallazgos.every(h => h.dienteRelacionado === null)).toBe(true);
    expect(r.limitaciones).toContain("No se pudo relacionar cada hallazgo con un diente.");
  });

  it("modelo deshabilitado en el servicio: se marca no disponible y los demás siguen", () => {
    const versiones = conSeleccion().model_versions.map(v => v.module === "dentadetect" ? { ...v, enabled: false } : v);
    const r = proyectarAnalisis(conSeleccion({ model_versions: versiones }), IMAGEN, TODOS);
    expect(r.modelos).toMatchObject({ detect: "no_disponible", toothseg: "ok" });
    expect(r.estado).toBe("parcial");
  });

  it("modelo no autorizado por DentaIA: no se pide ni se muestra, sin marcar el resultado como parcial", () => {
    const r = proyectarAnalisis(conSeleccion(), IMAGEN, { ...TODOS, detect: false });
    expect(r.modelos.detect).toBe("no_solicitado");
    expect(r.hallazgos).toEqual([]);
    expect(r.estado).toBe("completo");
  });

  it("la red de calidad falla pero las reglas aceptan: continúa con aviso", () => {
    const r = proyectarAnalisis(conSeleccion({
      errors: { dentaquality_nn: "oom" },
      quality: { rules_acceptable: true, neural_acceptable: null, quality_status: "uncertain", rejection_reasons: [] },
    }), IMAGEN, TODOS);
    expect(r.calidad.estado).toBe("incierta");
    expect(r.estado).toBe("parcial");
    expect(r.dientes.length).toBeGreaterThan(0);
    expect(r.limitaciones).toContain("El modelo de calidad no respondió; la foto se validó solo con reglas.");
  });

  it("fallan las reglas de calidad: no es seguro continuar y no se muestra nada más", () => {
    const r = proyectarAnalisis(conSeleccion({ errors: { dentaquality_rules: "x" } }), IMAGEN, TODOS);
    expect(r.estado).toBe("error");
    expect(r.calidad.estado).toBe("no_evaluada");
    expect(r.dientes).toEqual([]);
    expect(r.hallazgos).toEqual([]);
    expect(proyectarAnalisis(conSeleccion({ analysis_status: "error" }), IMAGEN, TODOS).estado).toBe("error");
  });

  it("categorías desconocidas se descartan y marcan el resultado como parcial", () => {
    const r = proyectarAnalisis(conSeleccion({ detections: [{ instance_id: 9, bbox: [1, 1, 20, 20], score: 0.9, class_id: 99, class_name: "tumor" }] }), IMAGEN, TODOS);
    expect(r.estado).toBe("parcial");
    expect(r.hallazgos).toEqual([]);
  });
});

describe("reutilización DI-213 / DI-214", () => {
  it("adapta DentaDetect al contrato Premium existente sin crear un esquema nuevo", () => {
    const premium = aResultadoPremium(proyectarAnalisis(conSeleccion(), IMAGEN, TODOS), "pretrained-rfdetr-small+e45f9d6e");
    expect(premium).not.toBeNull();
    expect(() => assertPremiumVisionResult(premium)).not.toThrow();
    expect(premium!.evaluation.detections.map(d => d.category.original_label)).toEqual(["caries", "tooth_discolation"]);
    const patientId = "50000000-0000-4000-8000-000000000001";
    const analysisId = "50000000-0000-4000-8000-000000000002";
    const chart = expedienteDto({
      patientId, patientName: null, encounters: [], records: [], reviews: [],
      analyses: [{ id: analysisId, date: "2026-12-01T00:00:00.000Z", version: "v1", source: "premium-vision", result: premium }],
    }, patientId);
    expect(chart.observations).toHaveLength(2);
    expect(chart.observations[0]).toMatchObject({ analysisId, key: "detection:0", source: "premium-vision" });
    expect(chart.observations[0]).not.toHaveProperty("tooth");
    expect(chart.availablePhotos).toEqual([]);
  });

  it("con otros modelos fallidos, la evaluación Premium sigue siendo válida y parcial", () => {
    const premium = aResultadoPremium(proyectarAnalisis(conSeleccion({ errors: { dentatoothseg: "x" } }), IMAGEN, TODOS), "v");
    expect(() => assertPremiumVisionResult(premium)).not.toThrow();
    expect(premium!.evaluation.status).toBe("partially_evaluated");
  });

  it("sin DentaDetect utilizable no se fabrica ninguna evaluación", () => {
    expect(aResultadoPremium(proyectarAnalisis(conSeleccion({ errors: { dentadetect: "x" } }), IMAGEN, TODOS), "v")).toBeNull();
    expect(aResultadoPremium(proyectarAnalisis(conSeleccion(), IMAGEN, { ...TODOS, detect: false }), "v")).toBeNull();
  });

  it("una foto rechazada se traduce en no evaluable, sin hallazgos fabricados", () => {
    const rechazada = proyectarAnalisis(conSeleccion({ analysis_status: "quality_rejected", quality: { rules_acceptable: false, neural_acceptable: false, quality_status: "rejected", rejection_reasons: ["blurry"] } }), IMAGEN, TODOS);
    const premium = aResultadoPremium(rechazada, "v");
    expect(() => assertPremiumVisionResult(premium)).not.toThrow();
    expect(premium!.evaluation.status).toBe("not_evaluable");
    expect(premium!.evaluation.detections).toEqual([]);
  });
});

describe("presentación", () => {
  it("agrupa como coincidencias las categorías que Smile V17 ya muestra", () => {
    const a = proyectarAnalisis(conSeleccion(), IMAGEN, TODOS);
    const { nuevos, coincidentes } = separarHallazgos(a.hallazgos, categoriasCubiertasPorSmile({ tonoEvaluado: true, ausenciasEvaluadas: false }));
    expect(nuevos.map(h => h.categoria)).toEqual(["caries"]);
    expect(coincidentes.map(h => h.categoria)).toEqual(["tooth_discolation"]);
    expect(categoriasCubiertasPorSmile({ tonoEvaluado: false, ausenciasEvaluadas: true })).toEqual(["missing teeth"]);
  });

  it("nunca muestra 100 % de confianza", () => {
    expect(porcentaje(0.9991)).toBe("99 %");
    expect(porcentaje(0.5)).toBe("50 %");
    expect(porcentaje(null)).toBe("—");
  });
});

describe("respuesta real de Railway con LesionSeg apagado", () => {
  const real = () => structuredClone(realRailway) as unknown as RespuestaKidsMl;
  const IMG = { ancho: 1280, alto: 636 };

  it("es válida y LesionSeg no se ejecutó: solo hay copias exactas de RF-DETR en lesion_findings", () => {
    const r = real();
    expect(esRespuestaKidsMl(r)).toBe(true);
    expect(r.processing_time_ms).not.toHaveProperty("dentalesionseg");
    expect(lesionSegHabilitado(r.model_versions)).toBe(false);
    expect(r.lesion_findings.length).toBe(r.detections.length);
    expect(respuestaSinLesionSeg(r, "sin_lesionseg", SOLICITADOS)).toBe(true);
  });

  it("rechaza cualquier hallazgo que no sea una copia exacta de una detección", () => {
    const casos: Array<(h: Record<string, unknown>) => void> = [
      h => { h.source = "dentalesionseg"; },
      h => { h.bbox = [0, 0, 10, 10]; },
      h => { h.score = 0.99; },
      h => { h.lesion_class = "calculus_x"; },
      h => { h.area_px = 1200; },
      h => { h.mask = "AAAA"; },
      h => { h.finding_id = "les_0"; },
    ];
    for (const alterar of casos) {
      const r = real();
      alterar(r.lesion_findings[0] as Record<string, unknown>);
      expect(respuestaSinLesionSeg(r, "sin_lesionseg", SOLICITADOS)).toBe(false);
    }
    const extra = real();
    extra.lesion_findings.push({ finding_id: "les_1", source: "dentalesionseg", lesion_class: "caries", bbox: [1, 1, 5, 5], score: 0.9, area_px: 16 });
    expect(respuestaSinLesionSeg(extra, "sin_lesionseg", SOLICITADOS)).toBe(false);
  });

  it("rechaza asociaciones de orígenes distintos de DentaDetect y tiempos de LesionSeg", () => {
    const r = real();
    r.spatial_associations[0] = { ...r.spatial_associations[0], source: "dentalesionseg" };
    expect(respuestaSinLesionSeg(r, "sin_lesionseg", SOLICITADOS)).toBe(false);
    const t = real();
    t.processing_time_ms = { ...t.processing_time_ms, dentalesionseg: 500 };
    expect(respuestaSinLesionSeg(t, "sin_lesionseg", SOLICITADOS)).toBe(false);
  });

  it("proyecta los cuatro modelos, relaciona hallazgos con dientes y no confirma piezas temporales", () => {
    const a = proyectarAnalisis(real(), IMG, TODOS);
    expect(a.estado).toBe("completo");
    expect(a.modelos).toEqual({ quality: "ok", toothseg: "ok", detect: "ok", fdi: "ok" });
    expect(a.dientes.length).toBe(7);
    expect(a.hallazgos.length).toBe(8);
    expect(a.hallazgos.every(h => h.dienteRelacionado !== null)).toBe(true);
    // El motor propuso 51/53/61... (temporales) con alternativa permanente: nunca se confirma.
    expect(a.dientes.every(d => d.fdiPropuesto === null && d.ambiguo && d.candidatosFdi.length === 1)).toBe(true);
    expect(textoFdi(a.dientes[0])).toMatch(/^Sin confirmar: posible [1-4][1-8]$/);
    expect(a.limitaciones.some(l => l.includes("piezas temporales"))).toBe(true);
    expect(JSON.stringify(a)).not.toMatch(/lesion_findings|dentalesionseg/);
  });

  it("alimenta el contrato Premium (DI-214) y el odontograma", () => {
    const premium = aResultadoPremium(proyectarAnalisis(real(), IMG, TODOS), "real");
    expect(premium).not.toBeNull();
    assertPremiumVisionResult(premium);
    expect(premium!.evaluation.detections.length).toBe(8);
    const obs = observacionesPremium({ id: "a1", date: "2026-12-01", version: "real", result: premium });
    expect(obs.map(o => o.label)).toContain("Cálculo dental");
  });
});

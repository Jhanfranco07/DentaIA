import { describe, expect, it } from "vitest";
import { assertPremiumVisionResult } from "../premium-vision/contract";
import { observacionesPremium } from "../odontograma/observaciones";
import { aResultadoPremium, esManifiestoModelos, esRespuestaKidsMl, lesionSegHabilitado, mascaraSegura, proyectarAnalisis, type ModulosActivos } from "./contrato";
import { categoriasCubiertasPorSmile, separarHallazgos, textoFdi } from "./presentacion";
import { PNG_1X1, respuestaSintetica } from "./fixtures/respuesta-sintetica";
import realAceptada from "./fixtures/real-sintetica-aceptada.json";
import realRechazada from "./fixtures/real-sintetica-rechazada.json";

const TODOS: ModulosActivos = { quality: true, toothseg: true, detect: true, fdi: true, depth: false };
const IMAGEN = { ancho: 1000, alto: 800 };

describe("contrato remoto DentaIA Kids ML", () => {
  it("acepta las respuestas reales obtenidas del servicio desplegado con imágenes sintéticas", () => {
    expect(esRespuestaKidsMl(realAceptada)).toBe(true);
    expect(esRespuestaKidsMl(realRechazada)).toBe(true);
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
    expect(esRespuestaKidsMl(null)).toBe(false);
    expect(esRespuestaKidsMl({ detail: "Not authenticated" })).toBe(false);
  });

  it("detecta LesionSeg habilitado en el manifiesto remoto", () => {
    expect(lesionSegHabilitado(respuestaSintetica({}, true).model_versions)).toBe(true);
    expect(lesionSegHabilitado(respuestaSintetica({}, false).model_versions)).toBe(false);
    expect(esManifiestoModelos({ deployment_profile: "deployment", models: respuestaSintetica().model_versions })).toBe(true);
    expect(esManifiestoModelos({ models: "x" })).toBe(false);
  });
});

describe("proyección DentaIA", () => {
  const a = proyectarAnalisis(respuestaSintetica({}, true), IMAGEN, TODOS);

  it("descarta por completo LesionSeg y sus asociaciones", () => {
    expect(JSON.stringify(a)).not.toContain("les_0");
    expect(JSON.stringify(a)).not.toContain("dentalesionseg");
    expect(a.modulosOmitidos).toContain("lesionseg");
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
  });

  it("si la calidad se rechaza no muestra segmentación ni hallazgos aunque el servicio los calcule", () => {
    const r = proyectarAnalisis(respuestaSintetica({
      analysis_status: "quality_rejected",
      quality: { rules_acceptable: false, neural_acceptable: false, quality_status: "rejected", rejection_reasons: ["blurry", "underexposed", "desconocido"] },
    }), IMAGEN, TODOS);
    expect(r.estado).toBe("calidad_rechazada");
    expect(r.dientes).toEqual([]);
    expect(r.hallazgos).toEqual([]);
    expect(r.calidad.motivos).toEqual(["La foto está desenfocada.", "La foto está oscura."]);
    const real = proyectarAnalisis(realRechazada as never, { ancho: 1240, alto: 820 }, TODOS);
    expect(real.estado).toBe("calidad_rechazada");
  });

  it("marca resultado parcial ante errores de módulos o categorías desconocidas", () => {
    const conError = proyectarAnalisis(respuestaSintetica({ errors: { dentatoothseg: "timeout" } }), IMAGEN, TODOS);
    expect(conError.estado).toBe("parcial");
    const desconocida = proyectarAnalisis(respuestaSintetica({ detections: [{ instance_id: 9, bbox: [1, 1, 20, 20], score: 0.9, class_id: 99, class_name: "tumor" }] }), IMAGEN, TODOS);
    expect(desconocida.estado).toBe("parcial");
    expect(desconocida.hallazgos).toEqual([]);
    expect(proyectarAnalisis(respuestaSintetica({ analysis_status: "error" }), IMAGEN, TODOS).estado).toBe("error");
  });

  it("respeta los interruptores locales por modelo", () => {
    const r = proyectarAnalisis(respuestaSintetica(), IMAGEN, { quality: true, toothseg: false, detect: true, fdi: false, depth: false });
    expect(r.dientes).toEqual([]);
    expect(r.modulosOmitidos).toEqual(expect.arrayContaining(["toothseg", "fdi", "depth"]));
    expect(r.hallazgos.every(h => h.dienteRelacionado === null)).toBe(true);
  });

  it("nunca presenta profundidad ni datos 3D", () => {
    expect(proyectarAnalisis(respuestaSintetica({ depth_available: true }), IMAGEN, TODOS).profundidadDisponible).toBe(false);
  });
});

describe("reutilización DI-213 / DI-214", () => {
  it("adapta DentaDetect al contrato Premium existente sin crear un esquema nuevo", () => {
    const premium = aResultadoPremium(proyectarAnalisis(respuestaSintetica(), IMAGEN, TODOS), "pretrained-rfdetr-small+e45f9d6e");
    expect(() => assertPremiumVisionResult(premium)).not.toThrow();
    expect(premium.evaluation.detections.map(d => d.category.original_label)).toEqual(["caries", "tooth_discolation"]);
    const observaciones = observacionesPremium({ id: "e1", date: "2026-12-01T00:00:00.000Z", version: "v1", result: premium });
    expect(observaciones).toHaveLength(2);
    expect(observaciones[0].source).toBe("premium-vision");
  });

  it("una foto rechazada se traduce en no evaluable, sin hallazgos fabricados", () => {
    const rechazada = proyectarAnalisis(respuestaSintetica({ analysis_status: "quality_rejected", quality: { rules_acceptable: false, neural_acceptable: false, quality_status: "rejected", rejection_reasons: ["blurry"] } }), IMAGEN, TODOS);
    const premium = aResultadoPremium(rechazada, "v");
    expect(() => assertPremiumVisionResult(premium)).not.toThrow();
    expect(premium.evaluation.status).toBe("not_evaluable");
    expect(premium.evaluation.detections).toEqual([]);
  });
});

describe("no duplicar hallazgos con Smile V17", () => {
  it("agrupa como coincidencias las categorías que el análisis básico ya muestra", () => {
    const a = proyectarAnalisis(respuestaSintetica(), IMAGEN, TODOS);
    const cubiertas = categoriasCubiertasPorSmile({ tonoEvaluado: true, ausenciasEvaluadas: false });
    const { nuevos, coincidentes } = separarHallazgos(a.hallazgos, cubiertas);
    expect(nuevos.map(h => h.categoria)).toEqual(["caries"]);
    expect(coincidentes.map(h => h.categoria)).toEqual(["tooth_discolation"]);
    expect(categoriasCubiertasPorSmile({ tonoEvaluado: false, ausenciasEvaluadas: true })).toEqual(["missing teeth"]);
  });
});

describe("presentación", () => {
  it("nunca muestra 100 % de confianza", async () => {
    const { porcentaje } = await import("./presentacion");
    expect(porcentaje(0.9991)).toBe("99 %");
    expect(porcentaje(0.5)).toBe("50 %");
    expect(porcentaje(null)).toBe("—");
  });
});

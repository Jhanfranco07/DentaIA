import test from "node:test";
import assert from "node:assert/strict";
import {
  bytesOverlay, estadoPersistido, leerSolicitudGuardado, proyectarHistorial, resultadoTecnico, rutasAnalisis, versionMotor,
} from "./smile-persistence.ts";
import { fallbackExplanation } from "./explicacion-plantilla.ts";

const PACIENTE = "11111111-1111-4111-8111-111111111111";
const ANALISIS = "22222222-2222-4222-8222-222222222222";
const region = { region_id: 1, label: "tooth", evaluable: true, reason: null, valid_pixels: 100, valid_fraction: .8, b_median: 20,
  level: "Leve", delta_l_halves: 1, delta_b_halves: 1, illumination_warning: false, partial: false, zone_fraction: 0, zone_level: null };
const result = { status: "evaluable", model: "teeth-4coz7/1", image_width: 800, image_height: 500, inference_ms: 20, analysis_ms: 4,
  thresholds: { b: 1 }, detected_regions: 1, evaluable_regions: 1, lighting_quality: "adequate", regions: [region], warnings: [], limitations: ["Orientativo"] };
const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

test("el guardado es opcional y exige una clave UUID estable", () => {
  assert.deepEqual(leerSolicitudGuardado(new Headers()), { guardar: false });
  assert.deepEqual(leerSolicitudGuardado(new Headers({ "x-dentaia-guardar": "1", "x-dentaia-operacion": ANALISIS.toUpperCase() })),
    { guardar: true, operacion: ANALISIS });
  for (const headers of [{ "x-dentaia-guardar": "1" }, { "x-dentaia-operacion": ANALISIS }, { "x-dentaia-guardar": "si", "x-dentaia-operacion": ANALISIS },
    { "x-dentaia-guardar": "1", "x-dentaia-operacion": "../x" }]) {
    assert.deepEqual(leerSolicitudGuardado(new Headers(headers)), { invalida: true });
  }
});

test("conserva el estado original y no convierte una predicción en diagnóstico", () => {
  assert.equal(estadoPersistido(result), "completed");
  assert.equal(estadoPersistido({ ...result, status: "partially_evaluable" }), "completed");
  assert.equal(estadoPersistido({ ...result, status: "not_evaluable" }), "not_evaluable");
  assert.equal(versionMotor(result), "Smile V17 · teeth-4coz7/1");
  assert.match(fallbackExplanation(result).disclaimer, /no es un diagnóstico/);
});

test("el JSON técnico guardado no incluye imágenes embebidas", () => {
  const tecnico = resultadoTecnico({ result, overlay_url: PNG_1PX, oral_analysis: { status: "evaluated", model: "oral-disease-union-xfe9b/8", detections: [], limitations: "x", overlay_url: PNG_1PX } });
  assert.deepEqual(tecnico.result, result);
  assert.ok(!JSON.stringify(tecnico).includes("base64"));
});

test("solo acepta como máscara un PNG real y acotado", () => {
  assert.equal(bytesOverlay(PNG_1PX)?.[1], 0x50);
  assert.equal(bytesOverlay(undefined), null);
  assert.equal(bytesOverlay("data:image/jpeg;base64,/9j/4AAQ"), null);
  assert.equal(bytesOverlay("data:image/png;base64,PHN2Zz48L3N2Zz4="), null);
  assert.equal(bytesOverlay("data:image/png;base64,%%%"), null);
});

test("las rutas privadas quedan bajo la carpeta del paciente", () => {
  assert.deepEqual(rutasAnalisis(PACIENTE, ANALISIS, "image/webp"),
    { original: `${PACIENTE}/${ANALISIS}/original.webp`, overlay: `${PACIENTE}/${ANALISIS}/overlay.png` });
  assert.throws(() => rutasAnalisis("..", ANALISIS, "image/png"));
});

test("la lectura descarta filas retiradas, inválidas y alcances vencidos sin inventar datos", () => {
  const base = { analyzed_at: "2026-12-01T10:00:00Z", engine_version: "Smile V17 · teeth-4coz7/1", original_object_path: "p", overlay_object_path: null, deleted_at: null };
  const filas = [
    { ...base, id: "a", status: "completed", technical_result: { result } },
    { ...base, id: "b", status: "deleted", technical_result: {}, deleted_at: "2026-12-01T11:00:00Z" },
    { ...base, id: "c", status: "completed", technical_result: { result: { status: "inventado" } } },
    { ...base, id: "d", status: "not_evaluable", technical_result: { result: { ...result, status: "not_evaluable" } } },
  ];
  const ahora = Date.parse("2026-12-01T12:00:00Z");
  const concesiones = [
    { id: "g1", analysis_id: "a", professional_id: "p1", expires_at: "2026-12-02T00:00:00Z", revoked_at: null },
    { id: "g2", analysis_id: "a", professional_id: "p2", expires_at: "2026-12-01T00:00:00Z", revoked_at: null },
    { id: "g3", analysis_id: "a", professional_id: "p3", expires_at: "2026-12-02T00:00:00Z", revoked_at: "2026-12-01T09:00:00Z" },
  ];
  const historial = proyectarHistorial(filas, concesiones, ahora);
  assert.deepEqual(historial.map(item => item.id), ["a", "d"]);
  assert.deepEqual(historial[0].shares.map(share => share.id), ["g1"]);
});

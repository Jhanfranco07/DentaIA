import test from "node:test";
import assert from "node:assert/strict";
import { evaluacionesCompartibles } from "./evaluaciones-cita-modelo.ts";

const region = (level, evaluable = true) => ({ evaluable, level });

test("solo ofrece evaluaciones que pueden compartirse, con etiquetas comprensibles y sin inventar hallazgos", () => {
  const lista = evaluacionesCompartibles([
    { id: "s1", analyzedAt: "2026-12-01T10:00:00Z", status: "completed", result: { status: "evaluable", regions: [region("Leve"), region("Moderado"), region("Sin amarillo destacado"), region("Leve", false)] } },
    { id: "s2", analyzedAt: "2026-12-02T10:00:00Z", status: "not_evaluable", result: { status: "not_evaluable", regions: [] } },
    { id: "s3", analyzedAt: "2026-11-30T10:00:00Z", status: "completed", result: { status: "evaluable", regions: [region("Sin amarillo destacado")] } },
  ], [
    { id: "p1", date: "2026-12-03T10:00:00Z", result: { evaluation: { status: "evaluated", detections: [{}, {}] } } },
    { id: "p2", date: "2026-12-04T10:00:00Z", result: { evaluation: { status: "not_evaluable", detections: [] } } },
    { id: "p3", date: "2026-11-29T10:00:00Z", result: { evaluation: { status: "evaluated_no_detections", detections: [] } } },
  ]);
  assert.deepEqual(lista.map(item => item.id), ["p1", "s1", "s3", "p3"]);
  assert.equal(lista.find(item => item.id === "s1").detalle, "2 regiones con amarillo destacado");
  assert.equal(lista.find(item => item.id === "s3").detalle, "Sin amarillo destacado");
  assert.equal(lista.find(item => item.id === "p1").detalle, "Con zonas localizadas (2)");
  assert.equal(lista.find(item => item.id === "p3").detalle, "Sin zonas localizadas");
});

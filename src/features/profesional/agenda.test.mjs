import test from "node:test";
import assert from "node:assert/strict";
import { filtrarCitas, resumenAgenda } from "./agenda.ts";

const cita = (id, status, preferred_date, preferred_time = null) => ({ id, status, preferred_date, preferred_time, contact_name: "P", contact_email: "p@x.test", message: "" });
const citas = [
  cita("a", "requested", "2026-12-05", "10:00"), cita("b", "requested", "2026-12-03"),
  cita("c", "confirmed", "2026-12-10"), cita("d", "confirmed", "2026-11-28"),
  cita("e", "completed", "2026-11-20"), cita("f", "completed", "2026-10-01"),
  cita("g", "declined", "2026-11-30"), cita("h", "cancelled", "2026-12-02"),
];

test("el resumen cuenta pendientes, próximas, atendidas en 30 días y citas activas con evaluaciones", () => {
  assert.deepEqual(resumenAgenda(citas, { a: 2, c: 1, e: 3, g: 1 }, "2026-12-01"),
    { porConfirmar: 2, proximas: 1, atendidas30: 1, conEvaluaciones: 2 });
});

test("el filtro ordena lo pendiente cronológicamente y el historial del más reciente al más antiguo", () => {
  assert.deepEqual(filtrarCitas(citas, "pendientes").map(c => c.id), ["b", "a"]);
  assert.deepEqual(filtrarCitas(citas, "proximas").map(c => c.id), ["d", "c"]);
  assert.deepEqual(filtrarCitas(citas, "historial").map(c => c.id), ["h", "g", "e", "f"]);
  assert.equal(filtrarCitas(citas, "todas").length, citas.length);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { entradaIA, explicacionCoherente, hechosColor, textoRespaldo, veredicto } from "./explicacion-color.ts";

const region = (cambios = {}) => ({ evaluable: true, partial: false, illumination_warning: false, level: "Sin amarillo destacado", zone_level: null, ...cambios });
const resultado = (regiones, luz = "adequate") => ({
  model: "teeth-4coz7/1", regions: regiones, detected_regions: regiones.length,
  evaluable_regions: regiones.filter(r => r.evaluable).length, lighting_quality: luz,
});

// Caso real de producción (2026-12-01): 20 regiones evaluadas, ninguna con amarillo, luz a revisar.
const sinAmarillo = hechosColor(resultado(Array.from({ length: 20 }, () => region({ illumination_warning: true })), "review"));

test("los hechos usan la misma regla que la tarjeta, incluidas las zonas localizadas", () => {
  const h = hechosColor(resultado([
    region(), region({ level: "Leve" }), region({ level: "Intenso" }),
    region({ partial: true, zone_level: "Moderado" }), region({ evaluable: false, level: "No evaluable" }),
  ]));
  assert.equal(h.estado, "con_amarillo");
  assert.equal(h.regionesEvaluables, 4);
  assert.equal(h.regionesConAmarillo, 3);
  assert.deepEqual(h.porNivel, { Leve: 1, Moderado: 1, Intenso: 1 });
  assert.equal(h.zonasLocalizadas, 1);
  assert.equal(veredicto(h), "Amarillo destacado en 3 regiones de 4 regiones evaluadas.");
});

test("resultado sin amarillo: veredicto explícito y entrada sin claves ambiguas", () => {
  assert.equal(sinAmarillo.estado, "sin_amarillo");
  assert.equal(sinAmarillo.iluminacion, "revisar");
  const entrada = entradaIA(sinAmarillo);
  assert.equal(entrada.veredicto, "Sin amarillo destacado en las 20 regiones evaluadas.");
  assert.equal(entrada.regiones_con_amarillo, 0);
  assert.ok(!("evaluable" in entrada) && !("levels" in entrada));
});

test("rechaza la explicación contradictoria vista en producción", () => {
  const real = "El color presenta un nivel visual amarillo destacado con una evaluación de 20. La iluminación necesita revisión para asegurar una mejor precisión en la observación. No se observan niveles leves, moderados ni intensos en el análisis actual.";
  assert.equal(explicacionCoherente(real, sinAmarillo), false);
});

test("acepta explicaciones fieles y rechaza contradicciones, números inventados y diagnósticos", () => {
  assert.equal(explicacionCoherente("Revisamos 20 regiones y no se encontró amarillo destacado. Para una lectura más fiable, repite la foto con luz natural.", sinAmarillo), true);
  assert.equal(explicacionCoherente("Tus dientes se ven bien.", sinAmarillo), false, "debe negar el amarillo explícitamente");
  assert.equal(explicacionCoherente("No se encontró amarillo destacado en 25 regiones.", sinAmarillo), false, "número inventado");
  assert.equal(explicacionCoherente("No hay amarillo destacado; podría ser por el café.", sinAmarillo), false, "causa inventada");

  const con = hechosColor(resultado([region({ level: "Leve" }), region({ level: "Leve" }), region()]));
  assert.equal(explicacionCoherente("Se observa amarillo destacado leve en 2 de 3 regiones evaluadas. Es una observación visual, no un diagnóstico.", con), true);
  assert.equal(explicacionCoherente("No se observa amarillo destacado.", con), false, "niega lo que sí hay");
  assert.equal(explicacionCoherente("Se observa amarillo destacado intenso en 2 regiones.", con), false, "nivel inexistente");
  assert.equal(explicacionCoherente("Se observa amarillo destacado en algunas regiones.", con), false, "omite el número");
  assert.equal(explicacionCoherente("Hay amarillo destacado en 2 regiones; parece caries.", con), false, "diagnóstico");
});

test("el texto de respaldo es coherente con cada estado y habla de regiones", () => {
  assert.match(textoRespaldo(sinAmarillo), /^Revisamos 20 regiones dentales y no encontramos amarillo destacado/);
  assert.match(textoRespaldo(sinAmarillo), /iluminación/);
  const con = hechosColor(resultado([region({ level: "Moderado" }), region()]));
  assert.match(textoRespaldo(con), /amarillo destacado en 1 región dental de 2 \(1 moderado\)/);
  const nada = hechosColor(resultado([region({ evaluable: false, level: "No evaluable" })], "not_evaluable"));
  assert.equal(nada.estado, "no_evaluable");
  assert.match(textoRespaldo(nada), /No pudimos evaluar/);
  for (const h of [sinAmarillo, con, nada]) assert.equal(explicacionCoherente(textoRespaldo(h), h), true, "el respaldo pasa su propio control");
});

test("valida la forma del resultado Smile", () => {
  assert.equal(hechosColor(null), null);
  assert.equal(hechosColor({ ...resultado([region()]), model: "otro" }), null);
  assert.equal(hechosColor({ ...resultado([region()]), evaluable_regions: 5 }), null);
  assert.equal(hechosColor(resultado([region({ level: "Rojo" })])), null);
});

test("la ruta valida la respuesta de la IA y ya no envía datos de posición", () => {
  const ruta = readFileSync(new URL("../../app/api/desarrollo/dentaia-smile/explain/route.ts", import.meta.url), "utf8");
  assert.match(ruta, /explicacionCoherente\(text, hechos\)/);
  assert.match(ruta, /input: JSON\.stringify\(entradaIA\(hechos\)\)/);
  assert.doesNotMatch(ruta, /oralFacts|estructura:|ESTRUCTURA/);
});

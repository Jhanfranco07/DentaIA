import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const result = readFileSync(new URL("./ResultadosVisuales.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("./AnalisisDental.tsx", import.meta.url), "utf8");
const practices = readFileSync(new URL("../../app/paciente/buenas-practicas/page.tsx", import.meta.url), "utf8");

test("el resultado muestra solo el análisis de color, con textos clínicamente prudentes", () => {
  assert.match(page, /<ResultadosVisuales result=\{resultado\} image=\{vista\}/);
  assert.match(result, /Color de tus dientes/);
  assert.doesNotMatch(result, /Posición y posibles ausencias dentales|Oral Disease Union/);
  assert.doesNotMatch(result, /oral/);
  assert.doesNotMatch(page, /oral_analysis: \{|setOral|oral=\{/);
  assert.match(result, /no constituye diagnóstico/);
});

test("la cobertura de regiones no se presenta como precisión clínica", () => {
  assert.match(result, /result\.evaluable_regions \/ result\.detected_regions/);
  assert.match(result, /no es precisión ni confianza diagnóstica/);
  assert.doesNotMatch(result, /Math\.round\(d\.confidence \* 100\)/);
});

test("las recomendaciones y funciones Premium tienen destino y expectativas claras", () => {
  assert.match(result, /href="\/paciente\/buenas-practicas"/);
  assert.match(result, /href="\/premium"/);
  assert.match(result, /PRÓXIMAMENTE/);
  assert.match(practices, /higiene dental/);
  assert.match(practices, /no permite identificar por sí sola la causa/i);
});

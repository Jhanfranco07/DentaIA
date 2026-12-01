import { describe, expect, it } from "vitest";
import { GUIAS_BUCALES } from "@/features/buenas-practicas/contenido";
import { buscarGuiasBucales as buscar } from "@/features/buenas-practicas/busqueda";

describe("búsqueda de guías bucales", () => {
  it("publica al menos 25 temas con identificadores y fuentes únicos", () => {
    expect(GUIAS_BUCALES.length).toBeGreaterThanOrEqual(25);
    expect(new Set(GUIAS_BUCALES.map(g => g.id)).size).toBe(GUIAS_BUCALES.length);
    expect(GUIAS_BUCALES.every(g => g.fuente.url.startsWith("https://"))).toBe(true);
  });
  it.each([
    ["sensibilidad dental frio calor", "sensibilidad"],
    ["limpieza de protesis dentales", "protesis"],
    ["urgencias dentales golpes", "urgencias"],
    ["dolor de muela", "dolor-dental"],
    ["boca seca saliva", "boca-seca"],
    ["aftas llagas boca", "aftas"],
    ["bruxismo rechinar dientes", "bruxismo"],
  ])("encuentra %s", (consulta, id) => {
    expect(buscar(consulta)[0]?.id).toBe(id);
  });
  it("conserva la búsqueda sin acentos y no inventa resultados", () => {
    expect(buscar("sensibilidad dental frio")[0]?.id).toBe("sensibilidad");
    expect(buscar("xyzterminoinexistente")).toEqual([]);
  });
});

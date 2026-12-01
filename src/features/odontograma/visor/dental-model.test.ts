import { describe, expect, it } from "vitest";
import { DENTITIONS, toothName } from "./dental-model";

describe("denticiones FDI educativas", () => {
  it("incluye 20 temporales y 32 permanentes sin números repetidos", () => {
    for (const [name, count] of [["Temporal", 20], ["Permanente", 32]] as const) {
      const teeth = [...DENTITIONS[name].upper, ...DENTITIONS[name].lower];
      expect(teeth).toHaveLength(count);
      expect(new Set(teeth).size).toBe(count);
    }
  });
  it("la dentición mixta reemplaza incisivos temporales y agrega primeros molares permanentes", () => {
    const teeth = [...DENTITIONS.Mixta.upper, ...DENTITIONS.Mixta.lower];
    expect(teeth).toEqual(expect.arrayContaining(["11", "21", "31", "41", "16", "26", "36", "46"]));
    expect(teeth).not.toEqual(expect.arrayContaining(["51", "61", "81", "71"]));
    expect(new Set(teeth).size).toBe(teeth.length);
  });
  it("identifica posición, lado, arcada y etapa de una pieza", () => {
    expect(toothName("54")).toBe("primer molar superior derecho temporal");
    expect(toothName("36")).toBe("primer molar inferior izquierdo permanente");
  });
});

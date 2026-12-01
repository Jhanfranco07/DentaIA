export type Dentition = "Temporal" | "Mixta" | "Permanente";

// Ejemplos educativos FDI. En la mixta, los incisivos permanentes y primeros
// molares ocupan posiciones distintas de los temporales que siguen presentes.
export const DENTITIONS: Record<Dentition, { upper: readonly string[]; lower: readonly string[]; description: string }> = {
  Temporal: {
    upper: ["55", "54", "53", "52", "51", "61", "62", "63", "64", "65"],
    lower: ["85", "84", "83", "82", "81", "71", "72", "73", "74", "75"],
    description: "20 piezas temporales",
  },
  Mixta: {
    upper: ["16", "55", "54", "53", "12", "11", "21", "22", "63", "64", "65", "26"],
    lower: ["46", "85", "84", "83", "42", "41", "31", "32", "73", "74", "75", "36"],
    description: "Ejemplo de dentición mixta a los 8 años",
  },
  Permanente: {
    upper: ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28"],
    lower: ["48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"],
    description: "Hasta 32 piezas permanentes",
  },
};

export function toothName(fdi: string): string {
  const quadrant = Number(fdi[0]);
  const position = Number(fdi[1]);
  const temporal = quadrant >= 5;
  const names = temporal
    ? ["", "incisivo central", "incisivo lateral", "canino", "primer molar", "segundo molar"]
    : ["", "incisivo central", "incisivo lateral", "canino", "primer premolar", "segundo premolar", "primer molar", "segundo molar", "tercer molar"];
  const arch = [1, 2, 5, 6].includes(quadrant) ? "superior" : "inferior";
  const side = [1, 4, 5, 8].includes(quadrant) ? "derecho" : "izquierdo";
  return `${names[position]} ${arch} ${side} ${temporal ? "temporal" : "permanente"}`;
}

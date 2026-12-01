/**
 * Hechos del análisis de color de Smile V17 y control de coherencia de la explicación con IA.
 *
 * Única fuente de verdad: la interfaz, el texto de respaldo y la IA usan el mismo conteo.
 * Una región "con amarillo destacado" es una región evaluable con nivel Leve/Moderado/Intenso
 * o con una zona localizada (`partial`). Las regiones no son dientes confirmados.
 */

export const NIVELES_AMARILLO = ["Leve", "Moderado", "Intenso"] as const;
type Nivel = typeof NIVELES_AMARILLO[number];
const NIVELES_REGION = ["No evaluable", "Sin amarillo destacado", ...NIVELES_AMARILLO] as const;

export type RegionColor = {
  evaluable: boolean;
  partial: boolean;
  illumination_warning: boolean;
  level: string;
  zone_level?: string | null;
};

export type HechosColor = {
  estado: "no_evaluable" | "sin_amarillo" | "con_amarillo";
  regionesDetectadas: number;
  regionesEvaluables: number;
  regionesConAmarillo: number;
  /** Nivel de cada región con amarillo: el de la región o, si solo hay zona localizada, el de la zona. */
  porNivel: Record<Nivel, number>;
  /** Regiones con amarillo solo en una zona localizada (no en toda la región). */
  zonasLocalizadas: number;
  iluminacion: "adecuada" | "revisar" | "no_evaluable";
};

const esNivel = (v: unknown): v is Nivel => NIVELES_AMARILLO.includes(v as Nivel);

/** Misma regla que la tarjeta "Color de tus dientes". */
export function regionConAmarillo(r: RegionColor) {
  return r.evaluable && (r.partial || r.level !== "Sin amarillo destacado");
}

/** Valida el resultado Smile recibido y calcula los hechos. Devuelve null si la forma no es la esperada. */
export function hechosColor(value: unknown): HechosColor | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (r.model !== "teeth-4coz7/1" || !Array.isArray(r.regions) || r.regions.length > 64
    || !Number.isInteger(r.evaluable_regions) || !Number.isInteger(r.detected_regions)
    || !["adequate", "review", "not_evaluable"].includes(String(r.lighting_quality))) return null;
  const porNivel: Record<Nivel, number> = { Leve: 0, Moderado: 0, Intenso: 0 };
  let evaluables = 0, conAmarillo = 0, zonas = 0;
  for (const item of r.regions) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const region = item as Record<string, unknown>;
    if (typeof region.evaluable !== "boolean" || typeof region.partial !== "boolean" || typeof region.illumination_warning !== "boolean"
      || !NIVELES_REGION.includes(region.level as never)
      || !(region.zone_level === undefined || region.zone_level === null || region.zone_level === "Sin amarillo destacado" || esNivel(region.zone_level))) return null;
    if (!region.evaluable) continue;
    evaluables += 1;
    if (!regionConAmarillo(region as RegionColor)) continue;
    conAmarillo += 1;
    if (esNivel(region.level)) porNivel[region.level] += 1;
    else {
      zonas += 1;
      if (esNivel(region.zone_level)) porNivel[region.zone_level] += 1;
    }
  }
  if (evaluables !== r.evaluable_regions || r.regions.length !== r.detected_regions) return null;
  return {
    estado: evaluables === 0 ? "no_evaluable" : conAmarillo ? "con_amarillo" : "sin_amarillo",
    regionesDetectadas: r.regions.length,
    regionesEvaluables: evaluables,
    regionesConAmarillo: conAmarillo,
    porNivel,
    zonasLocalizadas: zonas,
    iluminacion: r.lighting_quality === "adequate" ? "adecuada" : r.lighting_quality === "review" ? "revisar" : "no_evaluable",
  };
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Veredicto en una frase; la IA debe respetarlo literalmente. */
export function veredicto(h: HechosColor) {
  if (h.estado === "no_evaluable") return "No se pudo evaluar la tonalidad en esta fotografía.";
  if (h.estado === "sin_amarillo") return `Sin amarillo destacado en las ${plural(h.regionesEvaluables, "región evaluada", "regiones evaluadas")}.`;
  return `Amarillo destacado en ${plural(h.regionesConAmarillo, "región", "regiones")} de ${plural(h.regionesEvaluables, "región evaluada", "regiones evaluadas")}.`;
}

/** Texto determinista, siempre coherente con el resultado. */
export function textoRespaldo(h: HechosColor) {
  if (h.estado === "no_evaluable") return "No pudimos evaluar con suficiente claridad la tonalidad en esta fotografía. Prueba con luz natural o neutra, de frente y sin filtros.";
  const luz = h.iluminacion === "revisar" ? " La iluminación de la foto puede influir: conviene repetirla con luz natural." : "";
  if (h.estado === "sin_amarillo") return `Revisamos ${plural(h.regionesEvaluables, "región dental", "regiones dentales")} y no encontramos amarillo destacado con estos parámetros visuales.${luz}`;
  const niveles = NIVELES_AMARILLO.filter(n => h.porNivel[n]).map(n => `${h.porNivel[n]} ${n.toLowerCase()}`).join(", ");
  return `Encontramos amarillo destacado en ${plural(h.regionesConAmarillo, "región dental", "regiones dentales")} de ${h.regionesEvaluables}${niveles ? ` (${niveles})` : ""}. Es una observación visual de esta fotografía, no un diagnóstico.${luz}`;
}

/** Instrucciones del modelo de lenguaje. */
export const INSTRUCCIONES_IA = [
  "Eres un asistente educativo de salud bucal. Explica en español sencillo, en un máximo de 300 caracteres, el resultado de un análisis de color dental hecho sobre una fotografía.",
  "Usa SOLO los hechos recibidos. El campo 'veredicto' es la conclusión: repítela con tus palabras sin contradecirla.",
  "Si regiones_con_amarillo es 0, di que no se encontró amarillo destacado y no menciones niveles leve, moderado ni intenso.",
  "Si regiones_con_amarillo es mayor que 0, menciona ese número exacto. No uses otros números que no estén en los hechos.",
  "Si iluminacion es 'revisar', puedes sugerir repetir la foto con mejor luz.",
  "Habla de 'regiones', no de dientes concretos. No nombres enfermedades, causas, alimentos ni tratamientos, y no des diagnósticos.",
  "Dirígete al paciente con naturalidad: no menciones la palabra 'veredicto' ni los nombres de los campos, no repitas la misma idea y no afirmes que el resultado es confiable, preciso o definitivo.",
].join(" ");

/** Entrada explícita para la IA: claves en español y sin ambigüedad. */
export function entradaIA(h: HechosColor) {
  return {
    veredicto: veredicto(h),
    regiones_detectadas: h.regionesDetectadas,
    regiones_evaluadas: h.regionesEvaluables,
    regiones_con_amarillo: h.regionesConAmarillo,
    niveles_en_regiones_con_amarillo: { leve: h.porNivel.Leve, moderado: h.porNivel.Moderado, intenso: h.porNivel.Intenso },
    iluminacion: h.iluminacion,
  };
}

// Fin de palabra compatible con tildes (\b de JavaScript no reconoce "é" como letra).
const PROHIBIDAS = /veredicto|confiable|preciso|definitiv|caries|enfermedad|patolog|infecci|fluorosis|\bplaca(?!\p{L})|sarro|c[aá]lculo|blanque|tratamiento|medicament|tabaco|cigarr|caf[eé](?!\p{L})|\bvino(?!\p{L})|diagn[oó]stico (es|de)|\btienes (una|un)(?!\p{L})/iu;
const NIVEL_NOMBRADO = /\b(leves?|moderad[oa]s?|intens[oa]s?)\b/i;
const NEGACION = "\\b(sin|ning[uú]n|ninguna|no (se )?(encontr|observ|detect|muestr|aprec|vi|ve|hay)\\w*)\\b[^.;]{0,50}amarill\\w*(\\s+destacad\\w*)?";
const niega = (t: string) => new RegExp(NEGACION, "i").test(t);
const sinNegaciones = (t: string) => t.replace(new RegExp(NEGACION, "gi"), "");
const afirmaAmarillo = (t: string) => /amarill/i.test(sinNegaciones(t));

/**
 * Comprueba que la explicación de la IA no contradiga el resultado ni invente datos.
 * Si devuelve false se usa el texto determinista.
 */
export function explicacionCoherente(texto: string, h: HechosColor) {
  const t = texto.normalize("NFC").trim();
  if (!t || t.length > 350 || PROHIBIDAS.test(t)) return false;
  // Solo números presentes en los hechos.
  const permitidos = new Set([h.regionesDetectadas, h.regionesEvaluables, h.regionesConAmarillo, ...Object.values(h.porNivel)].map(String));
  if ((t.match(/\d+(?:[.,]\d+)?/g) ?? []).some(n => !permitidos.has(n))) return false;
  if (h.estado === "no_evaluable") return !afirmaAmarillo(t) && !NIVEL_NOMBRADO.test(t);
  // Sin amarillo: debe negarlo, no afirmarlo en ninguna parte y no hablar de niveles.
  if (h.estado === "sin_amarillo") return niega(t) && !afirmaAmarillo(t) && !NIVEL_NOMBRADO.test(t);
  // Con amarillo: no puede negarlo, debe citar el número de regiones y solo nombrar niveles existentes.
  if (niega(t) || !afirmaAmarillo(t)) return false;
  if (!new RegExp(`(^|\\D)${h.regionesConAmarillo}(\\D|$)`).test(t)) return false;
  return NIVELES_AMARILLO.every(n => h.porNivel[n] > 0 || !new RegExp(`\\b${n.slice(0, 6)}`, "i").test(t));
}

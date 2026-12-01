import type { PremiumVisionCategory } from "../premium-vision/contract.ts";
import type { AnalisisMultimodelo, EstadoModelo, HallazgoLocalizado, ModeloSolicitable } from "./contrato.ts";

/**
 * Categorías que el análisis básico (Smile V17 + detector oral) ya muestra en la misma pantalla.
 * Smile V17 evalúa tonalidad → equivale a "tooth_discolation".
 * El detector oral básico marca "toothLoss" → equivale a "missing teeth".
 */
export function categoriasCubiertasPorSmile(smile: { tonoEvaluado: boolean; ausenciasEvaluadas: boolean }): PremiumVisionCategory[] {
  return [
    ...(smile.tonoEvaluado ? ["tooth_discolation" as const] : []),
    ...(smile.ausenciasEvaluadas ? ["missing teeth" as const] : []),
  ];
}

export type HallazgosPresentados = { nuevos: HallazgoLocalizado[]; coincidentes: HallazgoLocalizado[] };

/** No duplica hallazgos: los de categorías ya mostradas por Smile se agrupan como coincidencias. */
export function separarHallazgos(hallazgos: HallazgoLocalizado[], cubiertas: readonly PremiumVisionCategory[]): HallazgosPresentados {
  const set = new Set(cubiertas);
  return {
    nuevos: hallazgos.filter(h => !set.has(h.categoria)),
    coincidentes: hallazgos.filter(h => set.has(h.categoria)),
  };
}

/** Nunca muestra 100 %: una salida de modelo no es certeza. */
export const porcentaje = (n: number | null) => (n === null ? "—" : `${Math.min(99, Math.round(n * 100))} %`);

export function textoFdi(d: { fdiPropuesto: string | null; candidatosFdi: string[]; ambiguo: boolean }) {
  if (d.fdiPropuesto) return `Pieza candidata ${d.fdiPropuesto}`;
  if (d.ambiguo && d.candidatosFdi.length === 1) return `Sin confirmar: posible ${d.candidatosFdi[0]}`;
  if (d.ambiguo && d.candidatosFdi.length > 1) return `Ambigua: ${d.candidatosFdi.join(" o ")}`;
  if (d.ambiguo) return "Ambigua: sin candidato permanente";
  return "Sin número propuesto";
}

export const TITULO_ESTADO: Record<AnalisisMultimodelo["estado"], string> = {
  completo: "Análisis completado",
  parcial: "Resultado parcial",
  calidad_rechazada: "La foto no superó el control de calidad",
  error: "El servicio no pudo analizar la foto",
};

export const TITULO_CALIDAD: Record<AnalisisMultimodelo["calidad"]["estado"], string> = {
  aceptada: "Calidad aceptada",
  rechazada: "Calidad insuficiente",
  incierta: "Calidad dudosa",
  no_evaluada: "Calidad no evaluada",
};

export const NOMBRE_MODELO: Record<ModeloSolicitable, string> = {
  quality: "Control de calidad (DentaQuality)",
  toothseg: "Segmentación de dientes (DentaToothSeg)",
  detect: "Zonas localizadas (DentaDetect)",
  fdi: "Números de pieza FDI (DentaFDI)",
};

export const TEXTO_ESTADO_MODELO: Record<EstadoModelo, string> = {
  ok: "Ejecutado",
  fallo: "No respondió",
  no_solicitado: "No activado en DentaIA",
  no_disponible: "No disponible en el servicio",
  omitido_por_calidad: "Omitido por la calidad de la foto",
  requiere_segmentacion: "Requiere la segmentación de dientes",
};

/** Modelos activados que no aportaron resultado en este análisis (para el aviso de resultado parcial). */
export function modelosSinResultado(a: AnalisisMultimodelo) {
  return (Object.entries(a.modelos) as Array<[ModeloSolicitable, EstadoModelo]>)
    .filter(([, e]) => e === "fallo" || e === "no_disponible" || e === "requiere_segmentacion")
    .map(([m, e]) => `${NOMBRE_MODELO[m]}: ${TEXTO_ESTADO_MODELO[e].toLowerCase()}`);
}

export function dienteDe(analisis: AnalisisMultimodelo, id: number | null) {
  return id === null ? null : analisis.dientes.find(d => d.id === id) ?? null;
}

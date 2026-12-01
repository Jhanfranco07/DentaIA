export type TipoEvaluacion = "smile" | "premium";
export type EvaluacionPropia = { kind: TipoEvaluacion; id: string; fecha: string; titulo: string; detalle: string };
export type SmileItem = { id: string; analyzedAt: string; status: string; result: { status: string; regions: { evaluable: boolean; level: string }[] } };
export type PremiumItem = { id: string; date: string; result: { evaluation: { status: string; detections: unknown[] } } };
const ESTADO_PREMIUM: Record<string, string> = {
  evaluated: "Con zonas localizadas", evaluated_no_detections: "Sin zonas localizadas", partially_evaluated: "Evaluación parcial",
};

/** Proyección pura para la lista de selección: solo evaluaciones que pueden compartirse. */
export function evaluacionesCompartibles(smile: SmileItem[], premium: PremiumItem[]): EvaluacionPropia[] {
  const tono = smile.filter(item => item.status === "completed").map(item => {
    const amarillas = item.result.regions.filter(r => r.evaluable && ["Leve", "Moderado", "Intenso"].includes(r.level)).length;
    return { kind: "smile" as const, id: item.id, fecha: item.analyzedAt, titulo: "Tonalidad dental · Smile V17",
      detalle: amarillas ? `${amarillas} ${amarillas === 1 ? "región" : "regiones"} con amarillo destacado` : "Sin amarillo destacado" };
  });
  const modelos = premium.filter(item => item.result.evaluation.status in ESTADO_PREMIUM).map(item => ({
    kind: "premium" as const, id: item.id, fecha: item.date, titulo: "Modelos especializados · Premium",
    detalle: `${ESTADO_PREMIUM[item.result.evaluation.status]}${item.result.evaluation.detections.length ? ` (${item.result.evaluation.detections.length})` : ""}`,
  }));
  return [...tono, ...modelos].sort((a, b) => b.fecha.localeCompare(a.fecha));
}

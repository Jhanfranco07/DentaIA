export type CitaAgenda = {
  id: string; contact_name: string; contact_email: string;
  preferred_date: string; preferred_time: string | null;
  status: string; message: string;
  /** Cita de práctica con un perfil de demostración académica. */
  is_demo?: boolean;
};
export type FiltroAgenda = "pendientes" | "proximas" | "historial" | "todas";

/** Resta días a una fecha ISO (YYYY-MM-DD) sin depender de la zona horaria del navegador. */
function menosDias(fecha: string, dias: number) {
  const d = new Date(fecha + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}

export function resumenAgenda(citas: CitaAgenda[], adjuntos: Record<string, number>, hoy: string) {
  const hace30 = menosDias(hoy, 30);
  return {
    porConfirmar: citas.filter(c => c.status === "requested").length,
    proximas: citas.filter(c => c.status === "confirmed" && c.preferred_date >= hoy).length,
    atendidas30: citas.filter(c => c.status === "completed" && c.preferred_date >= hace30).length,
    conEvaluaciones: citas.filter(c => ["requested", "confirmed"].includes(c.status) && (adjuntos[c.id] ?? 0) > 0).length,
  };
}

/** Pendientes y próximas en orden cronológico; historial del más reciente al más antiguo. */
export function filtrarCitas(citas: CitaAgenda[], filtro: FiltroAgenda) {
  const asc = (a: CitaAgenda, b: CitaAgenda) => (a.preferred_date + (a.preferred_time ?? "")).localeCompare(b.preferred_date + (b.preferred_time ?? ""));
  if (filtro === "pendientes") return citas.filter(c => c.status === "requested").sort(asc);
  if (filtro === "proximas") return citas.filter(c => c.status === "confirmed").sort(asc);
  if (filtro === "historial") return citas.filter(c => ["completed", "declined", "cancelled"].includes(c.status)).sort((a, b) => asc(b, a));
  return [...citas].sort((a, b) => asc(b, a));
}

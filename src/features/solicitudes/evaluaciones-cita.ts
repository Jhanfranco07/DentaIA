import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { cargarOdontologosAcademicos } from "@/features/directorio/academico";

/** Texto del consentimiento `cita-evaluaciones.v1` mostrado antes de adjuntar. */
export const CONSENTIMIENTO_CITA =
  "Autorizo que este odontólogo vea las evaluaciones seleccionadas cuando confirme la cita y que las registre en mi expediente al atenderme. Son orientaciones automáticas, no diagnósticos. Puedo retirarlas cuando quiera.";

import { evaluacionesCompartibles, type EvaluacionPropia, type PremiumItem, type SmileItem, type TipoEvaluacion } from "./evaluaciones-cita-modelo.ts";

export type { EvaluacionPropia, TipoEvaluacion };
export type CitaActiva = { id: string; fecha: string; hora: string | null; estado: "requested" | "confirmed"; odontologo: string };
export type Comparticion = { id: string; kind: TipoEvaluacion; evaluationId: string; appointmentId: string; odontologo: string; fechaCita: string; estadoCita: string };

const fechas = new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeZone: "America/Lima" });
export const formatoFecha = (valor: string) => fechas.format(new Date(valor.length === 10 ? valor + "T12:00:00-05:00" : valor));

async function token() {
  const { data, error } = await getSupabaseBrowserClient().auth.getSession();
  if (error || !data.session) throw new Error("SESION");
  return data.session.access_token;
}

/** Evaluaciones guardadas del paciente; se leen de Supabase, nunca se vuelve a analizar. */
export async function cargarEvaluacionesPropias(): Promise<EvaluacionPropia[]> {
  const authorization = { Authorization: "Bearer " + await token() };
  const [smile, premium] = await Promise.all([
    fetch("/api/patient/smile-history", { headers: authorization, cache: "no-store" }),
    fetch("/api/patient/premium-history/read", { method: "POST", headers: { ...authorization, "Content-Type": "application/json" }, body: "{}", cache: "no-store" }),
  ]);
  const smileItems: SmileItem[] = smile.ok ? (await smile.json()).analyses ?? [] : [];
  const premiumItems: PremiumItem[] = premium.ok ? (await premium.json()).items ?? [] : [];
  return evaluacionesCompartibles(smileItems, premiumItems);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Filtro PostgREST: citas reales o de práctica con perfiles académicos habilitados. La RLS sigue decidiendo el acceso. */
export function filtroCitasGestionables(academicos: Set<string>) {
  const ids = [...academicos].filter(id => UUID.test(id));
  return ids.length ? `is_demo.eq.false,and(is_demo.eq.true,dentist_id.in.(${ids.join(",")}))` : "is_demo.eq.false";
}

export async function cargarCitasActivas(userId: string): Promise<CitaActiva[]> {
  const academicos = await cargarOdontologosAcademicos();
  const { data, error } = await getSupabaseBrowserClient().from("appointment_requests")
    .select("id,preferred_date,preferred_time,status,dentists(name)")
    .eq("user_id", userId).or(filtroCitasGestionables(academicos)).in("status", ["requested", "confirmed"])
    .order("preferred_date", { ascending: true }).limit(20);
  if (error) throw error;
  return (data ?? []).map(cita => ({
    id: cita.id, fecha: cita.preferred_date, hora: cita.preferred_time, estado: cita.status as CitaActiva["estado"],
    odontologo: (cita.dentists as { name?: string } | null)?.name ?? "Odontólogo",
  }));
}

export async function cargarComparticiones(): Promise<Comparticion[]> {
  const { data, error } = await getSupabaseBrowserClient().from("appointment_shared_evaluations")
    .select("id,kind,evaluation_id,appointment_id,appointment_requests(preferred_date,status,dentists(name))")
    .is("revoked_at", null).limit(200);
  if (error) throw error;
  return (data ?? []).map(fila => {
    const cita = fila.appointment_requests as { preferred_date?: string; status?: string; dentists?: { name?: string } | null } | null;
    return { id: fila.id, kind: fila.kind as TipoEvaluacion, evaluationId: fila.evaluation_id, appointmentId: fila.appointment_id,
      odontologo: cita?.dentists?.name ?? "Odontólogo", fechaCita: cita?.preferred_date ?? "", estadoCita: cita?.status ?? "" };
  });
}

export async function compartirConCita(appointmentId: string, items: { kind: TipoEvaluacion; id: string }[]) {
  const { data, error } = await getSupabaseBrowserClient().rpc("share_evaluations_with_appointment", {
    p_appointment_id: appointmentId, p_items: items, p_accepted: true,
  });
  if (error || typeof data !== "number") throw new Error("COMPARTIR");
  return data;
}

export async function retirarDeCita(shareId: string) {
  const { error } = await getSupabaseBrowserClient().rpc("unshare_appointment_evaluation", { p_share_id: shareId });
  if (error) throw new Error("RETIRAR");
}

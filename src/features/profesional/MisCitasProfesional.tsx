"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import EvaluacionesAdjuntas from "./EvaluacionesAdjuntas";
import { resumenAgenda, filtrarCitas, type CitaAgenda, type FiltroAgenda } from "./agenda";
import styles from "./citas-profesional.module.css";

const etiquetas: Record<string,string> = {
  requested: "Pendiente", confirmed: "Confirmada", completed: "Atendida",
  declined: "Rechazada", cancelled: "Cancelada",
};
const FILTROS: { id: FiltroAgenda; texto: string }[] = [
  { id: "pendientes", texto: "Por confirmar" }, { id: "proximas", texto: "Próximas" },
  { id: "historial", texto: "Historial" }, { id: "todas", texto: "Todas" },
];
type Accion = "confirmar"|"rechazar"|"completar"|"cancelar";
const PREGUNTA: Record<Accion,string> = {
  confirmar: "Confirmar la cita. El paciente verá que está confirmada y podrás ver sus evaluaciones adjuntas.",
  rechazar: "Rechazar la solicitud. El paciente dejará de compartir evaluaciones contigo.",
  completar: "Marcar como atendida. Solo hazlo si la consulta ya se realizó.",
  cancelar: "Cancelar la cita confirmada.",
};
const hoyLima = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" });

export default function MisCitasProfesional({ dentistId }: { dentistId: string }) {
  const [citas, setCitas] = useState<CitaAgenda[]>([]);
  const [adjuntos, setAdjuntos] = useState<Record<string, number>>({});
  const [cargando, setCargando] = useState(true);
  const [operando, setOperando] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState<{ id: string; accion: Accion } | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroAgenda>("pendientes");
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let activo = true;
    setCargando(true); setError("");
    void (async () => {
      try {
        const cliente = getSupabaseBrowserClient();
        const [lista, recuento] = await Promise.all([
          cliente.from("appointment_requests")
            // Citas reales y, si el perfil está habilitado para la demostración académica, citas de práctica.
            // La RLS solo devuelve las filas que este profesional puede gestionar.
            .select("id,contact_name,contact_email,preferred_date,preferred_time,status,message,is_demo")
            .eq("dentist_id",dentistId)
            .order("preferred_date",{ascending:false}).limit(100),
          cliente.rpc("appointment_share_counts_for_professional", { p_dentist_id: dentistId }),
        ]);
        if (!activo) return;
        if (lista.error) throw lista.error;
        setCitas(lista.data ?? []);
        setAdjuntos(!recuento.error && recuento.data && typeof recuento.data === "object" ? recuento.data as Record<string, number> : {});
      } catch { if (activo) setError("No se pudo consultar tu agenda. Inténtalo de nuevo."); }
      finally { if (activo) setCargando(false); }
    })();
    return () => { activo = false; };
  },[dentistId,revision]);

  const resumen = useMemo(() => resumenAgenda(citas, adjuntos, hoyLima()), [citas, adjuntos]);
  const visibles = useMemo(() => filtrarCitas(citas, filtro), [citas, filtro]);

  async function gestionar(id: string, accion: Accion) {
    if (operando) return;
    setOperando(id); setError(""); setAviso(""); setPendiente(null);
    try {
      const { data,error } = await getSupabaseBrowserClient().rpc("gestionar_cita_profesional",{ p_solicitud_id:id, p_accion:accion });
      if (error || !data || typeof data !== "object" || !("ok" in data) || data.ok !== true) throw new Error("ERROR");
      const expediente = (data as { expediente?: { linked?: boolean } | null }).expediente;
      setAviso(accion === "completar"
        ? expediente?.linked
          ? "Atención registrada en el expediente. Revisa y confirma los hallazgos del paciente en Pacientes autorizados → Odontograma."
          : "Cita marcada como atendida."
        : accion === "confirmar" ? "Cita confirmada." : accion === "rechazar" ? "Solicitud rechazada." : "Cita cancelada.");
      setRevision(v=>v+1);
    } catch { setError("No se pudo actualizar la cita. Comprueba la fecha y el estado antes de reintentar."); }
    finally { setOperando(null); }
  }

  return <section id="mis-citas-reales-seccion" className={styles.panel} aria-labelledby="mis-citas-reales">
    <header className={styles.cabecera}>
      <div><span className={styles.etiqueta}>AGENDA PROFESIONAL</span>
        <h2 id="mis-citas-reales">Mis citas</h2>
        <p>Confirma las solicitudes y revisa las evaluaciones que tus pacientes comparten antes de la consulta.</p></div>
      <button type="button" onClick={()=>setRevision(v=>v+1)} disabled={cargando||!!operando}>Actualizar</button>
    </header>

    <dl className={styles.resumen} aria-label="Resumen de tu agenda">
      <div data-tono="alerta"><dt>Por confirmar</dt><dd>{resumen.porConfirmar}</dd></div>
      <div><dt>Próximas confirmadas</dt><dd>{resumen.proximas}</dd></div>
      <div><dt>Atendidas (30 días)</dt><dd>{resumen.atendidas30}</dd></div>
      <div data-tono="info"><dt>Con evaluaciones</dt><dd>{resumen.conEvaluaciones}</dd></div>
    </dl>

    <div className={styles.filtros} role="tablist" aria-label="Filtrar citas">
      {FILTROS.map(f => <button key={f.id} type="button" role="tab" aria-selected={filtro === f.id} onClick={() => setFiltro(f.id)}>{f.texto}</button>)}
    </div>

    {error && <p role="alert" className={styles.error}>{error}</p>}
    {aviso && <p role="status" className={styles.exito}>{aviso}</p>}
    {cargando ? <p role="status">Consultando citas…</p> :
      !visibles.length ? <p className={styles.vacio}>{citas.length ? "No hay citas en esta vista." : "Todavía no recibiste solicitudes de citas. Cuando un paciente te elija en el directorio aparecerá aquí."}</p> :
      <div className={styles.lista}>{visibles.map(cita=>{
        const total = adjuntos[cita.id] ?? 0;
        const verAdjuntos = total > 0 && (cita.status === "confirmed" || cita.status === "completed");
        return <article key={cita.id} className={styles.cita}>
          <div className={styles.info}>
            <div className={styles.etiquetas}>
              <span className={styles.estado} data-estado={cita.status}>{etiquetas[cita.status]??cita.status}</span>
              {cita.is_demo && <span className={styles.insignia}>Demostración académica · paciente ficticio</span>}
              {total > 0 && <span className={styles.insignia}>{total} {total === 1 ? "evaluación adjunta" : "evaluaciones adjuntas"}{cita.status === "requested" ? " · visibles al confirmar" : ""}</span>}
            </div>
            <h3>{cita.contact_name}</h3>
            <p><strong>Fecha solicitada:</strong> {cita.preferred_date}{cita.preferred_time ? " · "+cita.preferred_time.slice(0,5):""}</p>
            <p><strong>Contacto registrado:</strong> {cita.contact_email}</p>
            {cita.message && <p className={styles.mensaje}>Nota: {cita.message}</p>}
          </div>
          <div className={styles.acciones}>
            {cita.status==="requested" && <>
              <button disabled={!!operando} onClick={()=>setPendiente({ id: cita.id, accion: "confirmar" })}>Confirmar</button>
              <button className={styles.secundario} disabled={!!operando} onClick={()=>setPendiente({ id: cita.id, accion: "rechazar" })}>Rechazar</button>
            </>}
            {cita.status==="confirmed" && <>
              <button disabled={!!operando||cita.preferred_date>hoyLima()} title={cita.preferred_date>hoyLima() ? "Disponible el día de la cita" : undefined}
                onClick={()=>setPendiente({ id: cita.id, accion: "completar" })}>Marcar atendida</button>
              <button className={styles.secundario} disabled={!!operando} onClick={()=>setPendiente({ id: cita.id, accion: "cancelar" })}>Cancelar</button>
            </>}
            {verAdjuntos && <button className={styles.secundario} aria-expanded={abierta === cita.id}
              onClick={() => setAbierta(actual => actual === cita.id ? null : cita.id)}>{abierta === cita.id ? "Ocultar evaluaciones" : "Ver evaluaciones"}</button>}
          </div>
          {pendiente?.id === cita.id && <div className={styles.confirmacion} role="group" aria-label="Confirmar acción">
            <p>{PREGUNTA[pendiente.accion]}</p>
            <button disabled={!!operando} onClick={()=>void gestionar(cita.id, pendiente.accion)}>{operando === cita.id ? "Guardando…" : "Sí, continuar"}</button>
            <button className={styles.secundario} onClick={()=>setPendiente(null)}>Volver</button>
          </div>}
          {abierta === cita.id && <div className={styles.detalle}><EvaluacionesAdjuntas citaId={cita.id} /></div>}
        </article>;
      })}</div>}
    <p className={styles.nota}>Marca una consulta como atendida solo después de realizarla. Si el paciente compartió evaluaciones, se registran en su expediente para que confirmes o corrijas los hallazgos en el odontograma.</p>
  </section>;
}

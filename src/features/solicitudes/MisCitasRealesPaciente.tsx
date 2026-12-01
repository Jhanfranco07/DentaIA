"use client";

import { useEffect, useState } from "react";
import { useSesion } from "@/features/cuenta/useSesion";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import Link from "next/link";
import { cargarComparticiones, retirarDeCita, type Comparticion } from "./evaluaciones-cita";
import styles from "./citas-reales.module.css";
import { cargarOdontologosAcademicos } from "@/features/directorio/academico";
import { filtroCitasGestionables } from "./evaluaciones-cita";

type Cita = {
  id: string; preferred_date: string; preferred_time: string | null;
  status: string; is_demo: boolean; dentists: { name: string } | null;
};
const estados: Record<string, string> = {
  requested: "Pendiente de confirmación", confirmed: "Confirmada",
  completed: "Atención completada", declined: "Rechazada", cancelled: "Cancelada",
};
export default function MisCitasRealesPaciente() {
  const { usuario } = useSesion();
  const [citas, setCitas] = useState<Cita[]>([]);
  const [cargando,setCargando] = useState(true);
  const [error,setError] = useState("");
  const [revision,setRevision] = useState(0);
  const [cancelando,setCancelando] = useState<string | null>(null);
  const [compartidas,setCompartidas] = useState<Comparticion[]>([]);

  useEffect(()=>{
    let vivo=true;
    setCitas([]);setCargando(true);setError("");
    if(!usuario?.id){setCargando(false);return;}
    const userId=usuario.id;
    void (async()=>{
      try {
        // Citas reales y citas de práctica con perfiles de demostración académica habilitados.
        const academicos=await cargarOdontologosAcademicos();
        const { data,error }=await getSupabaseBrowserClient()
          .from("appointment_requests")
          .select("id,preferred_date,preferred_time,status,is_demo,dentists(name)")
          .eq("user_id",userId).or(filtroCitasGestionables(academicos))
          .order("created_at",{ascending:false}).limit(60);
        if (!vivo) return;
        if(error) throw error;
        setCitas(data??[]);
        setCompartidas(await cargarComparticiones().catch(()=>[]));
      } catch {if(vivo)setError("No pudimos consultar tus citas reales.");}
      finally{if(vivo)setCargando(false);}
    })();
    return()=>{vivo=false;};
  },[usuario?.id,revision]);
  async function cancelar(id:string){
    if(cancelando)return;
    if(!window.confirm("¿Deseas cancelar esta solicitud o cita?"))return;
    setCancelando(id);setError("");
    const {data,error}=await getSupabaseBrowserClient().rpc("cancelar_cita_paciente",{p_solicitud_id:id});
    if(error||!data)setError("No se pudo cancelar. Actualiza el estado y vuelve a intentar.");
    else setRevision(v=>v+1);
    setCancelando(null);
  }
  async function retirar(id:string){
    setError("");
    try { await retirarDeCita(id); setRevision(v=>v+1); }
    catch { setError("No se pudo retirar la evaluación. Inténtalo de nuevo."); }
  }
  return <section className={styles.panel} aria-labelledby="citas-reales-titulo">
    <header><div><span className={styles.etiqueta}>Agenda real</span>
      <h2 id="citas-reales-titulo">Mis citas odontológicas</h2>
      <p>Consulta el estado de tus solicitudes a profesionales reales y de tus citas de práctica con perfiles de demostración académica. Una solicitud no equivale a una cita confirmada.</p></div>
      <button type="button" disabled={cargando||!!cancelando} onClick={()=>setRevision(v=>v+1)}>Actualizar</button>
    </header>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    {cargando?<p role="status">Consultando citas…</p>:
      !citas.length?<p className={styles.vacio}>Aún no tienes citas solicitadas.</p>:
      <div className={styles.lista}>{citas.map(cita=><article className={styles.cita} key={cita.id}>
        <div><span className={styles.estado} data-estado={cita.status}>{estados[cita.status]??cita.status}</span>
          {cita.is_demo&&<span className={styles.estado} data-estado="academica">Demostración académica · ficticia</span>}
          <h3>{cita.dentists?.name??"Profesional odontológico"}</h3>
          <p>Fecha solicitada: {cita.preferred_date}{cita.preferred_time?" · "+cita.preferred_time.slice(0,5):""}</p>
          {cita.status==="completed"&&!cita.is_demo&&<p>Ya puedes valorar esta atención desde la ficha del odontólogo.</p>}
          {(()=>{const propias=compartidas.filter(c=>c.appointmentId===cita.id);
            if(!propias.length) return (cita.status==="requested"||cita.status==="confirmed")
              ? <p>Puedes adjuntar tus evaluaciones guardadas desde <Link href="/resultados">Mis resultados</Link>.</p> : null;
            return <div className={styles.adjuntas}><p><strong>{propias.length} {propias.length===1?"evaluación adjunta":"evaluaciones adjuntas"}</strong>{cita.status==="requested"?" · el odontólogo las verá al confirmar":""}</p>
              <ul>{propias.map(c=><li key={c.id}>{c.kind==="smile"?"Tonalidad · Smile V17":"Modelos especializados · Premium"}
                {(cita.status==="requested"||cita.status==="confirmed"||cita.status==="completed")&&<button type="button" onClick={()=>void retirar(c.id)}>Retirar</button>}</li>)}</ul></div>;})()}
        </div>
        {(cita.status==="requested"||cita.status==="confirmed")&&<button type="button"
          disabled={!!cancelando} onClick={()=>void cancelar(cita.id)}>{cancelando===cita.id?"Cancelando…":"Cancelar cita"}</button>}
      </article>)}</div>}
  </section>;
}

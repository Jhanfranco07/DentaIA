"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSesion } from "@/features/cuenta/useSesion";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { leerRutinaDelDia, type EstadoDiaRutina } from "@/features/rutinas/datos";
import { fechaHoyLima } from "@/features/rutinas/modelo";
import { Icono } from "@/components/Identidad";
import styles from "./resumen-rutina-panel.module.css";

export default function ResumenRutinaPanel() {
  const { usuario } = useSesion();
  const [estado, setEstado] = useState<EstadoDiaRutina | null>(null);
  const [situacion, setSituacion] = useState<"cargando" | "listo" | "error">("cargando");

  useEffect(() => {
    let vigente = true;
    setEstado(null);
    if (!usuario?.id) { setSituacion("error"); return; }
    const refrescar = async () => {
      try {
        const resultado = await leerRutinaDelDia(getSupabaseBrowserClient(), usuario.id, fechaHoyLima());
        if (vigente) { setEstado(resultado); setSituacion("listo"); }
      } catch { if (vigente) { setEstado(null); setSituacion("error"); } }
    };
    setSituacion("cargando");
    void refrescar();
    const visible = () => { if (document.visibilityState === "visible") void refrescar(); };
    window.addEventListener("focus", visible);
    window.addEventListener("dentaia:rutina-actualizada", visible);
    return () => {
      vigente = false;
      window.removeEventListener("focus", visible);
      window.removeEventListener("dentaia:rutina-actualizada", visible);
    };
  }, [usuario?.id]);

  const actividades = estado?.actividades ?? [];
  const total = actividades.length;
  const hechas = actividades.filter(a => estado?.completadas.includes(a.id)).length;
  const porcentaje = total > 0 ? Math.round(hechas / total * 100) : 0;
  const completa = total > 0 && hechas === total;
  // Anillo de progreso: circunferencia de r=26.
  const circunferencia = 2 * Math.PI * 26;

  return <section className={styles.tarjeta} aria-labelledby="resumen-rutina-titulo" data-completa={completa}>
    <div className={styles.anillo} aria-hidden="true">
      <svg viewBox="0 0 64 64" width="64" height="64">
        <circle cx="32" cy="32" r="26" className={styles.pista} />
        <circle cx="32" cy="32" r="26" className={styles.valor} strokeDasharray={circunferencia}
          strokeDashoffset={situacion === "listo" ? circunferencia * (1 - porcentaje / 100) : circunferencia} />
      </svg>
      <span>{completa ? <Icono nombre="check" size={22} /> : situacion === "listo" && total > 0 ? `${porcentaje}%` : <Icono nombre="reloj-lista" size={22} />}</span>
    </div>
    <div className={styles.texto}>
      <span className={styles.etiqueta}>Mi cuidado dental</span>
      <h2 id="resumen-rutina-titulo">Tu rutina de hoy</h2>
      {situacion === "cargando" ? <p role="status">Consultando tus actividades…</p> :
        situacion === "error" ? <p>No pudimos consultar tus actividades en este momento.</p> :
          total === 0 ? <p>No hay un plan preventivo disponible para hoy.</p> :
            <p>{completa ? "¡Todas tus actividades están registradas! Buen trabajo." : `Has registrado ${hechas} de ${total} actividades.`}</p>}
      {situacion === "listo" && total > 0 && <>
        <div className={styles.barra} role="progressbar" aria-label="Progreso de la rutina de hoy" aria-valuemin={0} aria-valuemax={total} aria-valuenow={hechas}>
          <i style={{ width: `${porcentaje}%` }} />
        </div>
        <ul className={styles.actividades} aria-label="Actividades de hoy">
          {actividades.slice(0, 4).map(a => {
            const hecha = estado?.completadas.includes(a.id) ?? false;
            return <li key={a.id} data-hecha={hecha}><span aria-hidden="true">{hecha ? <Icono nombre="check" size={13} /> : null}</span>{a.title}<span className="sr-only">{hecha ? " (registrada)" : " (pendiente)"}</span></li>;
          })}
        </ul>
      </>}
    </div>
    <Link href="/paciente/rutinas" className={styles.accion}>{completa ? "Ver progreso" : "Registrar actividades"} <Icono nombre="flecha" size={16} /></Link>
  </section>;
}

"use client";

import EncabezadoPortal from "@/components/EncabezadoPortal";
import Link from "next/link";
import { guardarPreferenciaAvisos, leerPreferenciaAvisos, leerHorarioAvisos, guardarHorarioAvisos, normalizarHorario, type HorarioAvisos } from "./configuracionAvisos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icono } from "@/components/Identidad";
import { useSesion } from "@/features/cuenta/useSesion";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { marcarActividadRutina, leerHistorialRutinas, leerRutinaDelDia, type EstadoDiaRutina } from "./datos";
import { fechaHoyLima, progresoDelDia, progresoHistorial, type MarcaRutina, type IntervaloAsignacion } from "./modelo";
import type { PlanCatalogo } from "./contrato";
import SeguimientoRutinasPaciente from "./SeguimientoRutinasPaciente";
import HistorialVisual from "./HistorialVisual";
import styles from "./rutinas.module.css";

const MOMENTOS = [
  { clave: "morning", titulo: "Por la mañana" },
  { clave: "daytime", titulo: "Durante el día" },
  { clave: "evening", titulo: "Por la noche" },
] as const;

type ClaveMomento = typeof MOMENTOS[number]["clave"];

/** Ícono dibujado para cada momento del día (sustituye los símbolos de texto). */
function IconoMomento({ clave }: { clave: ClaveMomento }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {clave === "morning" ? <><circle cx="12" cy="12" r="4.2" /><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" /></>
      : clave === "daytime" ? <><circle cx="12" cy="12" r="8.6" /><path d="M12 7.2V12l3.2 2" /></>
      : <path d="M19.5 14.6A8 8 0 1 1 9.4 4.5a6.4 6.4 0 0 0 10.1 10.1Z" />}
  </svg>;
}

type AvanceMomento = { clave: ClaveMomento; titulo: string; hechas: number; total: number };

/** Reloj del día en 3D: tres arcos (mañana, día, noche) que se llenan con lo registrado hoy. */
function RelojDia({ momentos, porcentaje, disponible }: { momentos: AvanceMomento[]; porcentaje: number; disponible: boolean }) {
  return <div className={styles.reloj} aria-hidden="true">
    <div className={styles.relojDisco}>
      <svg viewBox="0 0 120 120" className={styles.relojArcos}>
        {momentos.map((m, i) => {
          const lleno = m.total ? (m.hechas / m.total) * 92 : 0;
          return <g key={m.clave} style={{ "--i": i } as React.CSSProperties}>
            <circle cx="60" cy="60" r="48" pathLength={300} strokeDasharray="92 208" strokeDashoffset={-(i * 100 + 4)} className={styles.arcoFondo} />
            <circle cx="60" cy="60" r="48" pathLength={300} strokeDasharray={`${lleno} ${300 - lleno}`} strokeDashoffset={-(i * 100 + 4)} className={styles.arcoLleno} />
          </g>;
        })}
      </svg>
      <span className={styles.relojCentro}><strong>{disponible ? porcentaje + "%" : "—"}</strong><small>hoy</small></span>
      {momentos.map((m, i) => <span key={m.clave} className={styles.relojMomento} data-pos={i} data-hecho={m.total > 0 && m.hechas === m.total}><IconoMomento clave={m.clave} /></span>)}
    </div>
    <span className={styles.relojSombra} />
  </div>;
}

export default function RutinasPaciente() {
  const { usuario } = useSesion();
  const [hoy, setHoy] = useState(() => fechaHoyLima());
  const [fecha, setFecha] = useState(hoy);
  const [dia, setDia] = useState<EstadoDiaRutina | null>(null);
  const [marcas, setMarcas] = useState<MarcaRutina[]>([]);
  const [catalogo, setCatalogo] = useState<PlanCatalogo[]>([]);
  const [asignaciones, setAsignaciones] = useState<IntervaloAsignacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [avisosHabilitados, setAvisosHabilitados] = useState(true);
  const [horarioAvisos, setHorarioAvisos] = useState<HorarioAvisos>(() => normalizarHorario(null));
  useEffect(() => { if (usuario?.id) { setAvisosHabilitados(leerPreferenciaAvisos(usuario.id)); setHorarioAvisos(leerHorarioAvisos(usuario.id)); } }, [usuario?.id]);
  const esHoy = fecha === hoy;
  const pendientes = (dia?.actividades ?? []).filter(a => !dia?.completadas.includes(a.id));
  const siguiente = pendientes[0];
  const guiaPorActividad = (clave: string) => clave.includes("interdental") || clave.includes("hilo") ? "hilo" : clave.includes("cepillado") ? "cepillado" : null;
  useEffect(() => {
    const actualizar = () => setHoy(fechaHoyLima());
    window.addEventListener("focus", actualizar);
    window.addEventListener("visibilitychange", actualizar);
    const intervalo = window.setInterval(actualizar, 60000);
    return () => {
      window.removeEventListener("focus", actualizar);
      window.removeEventListener("visibilitychange", actualizar);
      window.clearInterval(intervalo);
    };
  }, []);

  const cargar = useCallback(async (activo: () => boolean = () => true) => {
    if (!usuario?.id) { if (activo()) { setDia(null); setMarcas([]); setCatalogo([]); setAsignaciones([]); setCargando(false); } return; }
    setCargando(true); setError(""); setDia(null); setMarcas([]); setCatalogo([]); setAsignaciones([]);
    try {
      const cliente = getSupabaseBrowserClient();
      const [estado, historial] = await Promise.all([
        leerRutinaDelDia(cliente, usuario.id, fecha),
        leerHistorialRutinas(cliente, usuario.id),
      ]);
      if (activo()) { setDia(estado); setMarcas(historial.marcas); setCatalogo(historial.catalogo); setAsignaciones(historial.asignaciones); }
    } catch {
      if (activo()) { setDia(null); setError("No pudimos cargar tus rutinas. Comprueba tu conexión e inténtalo otra vez."); }
    } finally { if (activo()) setCargando(false); }
  }, [usuario?.id, fecha, intento]);

  useEffect(() => {
    let activo = true;
    void cargar(() => activo);
    return () => { activo = false; };
  }, [cargar]);

  const progreso = progresoDelDia(dia?.actividades.length ?? 0,
    (dia?.actividades ?? []).filter(actividad => dia?.completadas.includes(actividad.id))
      .map(actividad => ({ activity_id: actividad.id, plan_id: dia?.plan?.id ?? "", completion_date: fecha })));
  const historial = useMemo(() => progresoHistorial(catalogo, marcas, asignaciones), [catalogo, marcas, asignaciones]);
  const diasCompletos = historial.filter(d => d.progreso && d.progreso.total > 0 && d.progreso.completadas === d.progreso.total).length;
  const progresoHoy = esHoy ? progreso.porcentaje : 0;
  const diasConRegistros = historial.length;
  const avanceMomentos: AvanceMomento[] = MOMENTOS.map(m => {
    const actividades = (dia?.actividades ?? []).filter(a => a.time_of_day === m.clave);
    return { clave: m.clave, titulo: m.titulo, total: actividades.length, hechas: actividades.filter(a => dia?.completadas.includes(a.id)).length };
  });

  async function alternar(actividadId: string, completada: boolean) {
    if (!usuario || !dia?.plan || !esHoy || guardando) return;
    setGuardando(actividadId); setError("");
    try {
      await marcarActividadRutina(getSupabaseBrowserClient(), usuario.id, dia.plan.id, actividadId, completada);
      await cargar();
      window.dispatchEvent(new Event("dentaia:rutina-actualizada"));
    } catch {
      setError("No se pudo guardar el cambio. Tu progreso no se actualizó; puedes volver a intentarlo.");
    } finally { setGuardando(null); }
  }

  return <section className={styles.pagina} aria-labelledby="rutinas-titulo">
    <EncabezadoPortal etiqueta="Mi cuidado dental" icono="escudo" titulo={<span id="rutinas-titulo">Mis rutinas</span>}
      descripcion="Registra tus hábitos, sigue tu progreso y accede a guías educativas personalizadas. Las propuestas se activan solo después de tu aceptación y no reemplazan un tratamiento odontológico."
      ilustracion={<RelojDia momentos={avanceMomentos} porcentaje={progresoHoy} disponible={!cargando && esHoy && !!dia?.plan} />} />

    <div className={styles.resumen} aria-label="Resumen de actividades">
      <div className={styles.resumenAvance}>
        <span className={styles.iconoResumen}><Icono nombre="reporte" size={28} /></span>
        <div className={styles.datoResumen}><span>Avance de hoy</span><strong>{cargando ? "—" : esHoy && dia?.plan ? progresoHoy + "%" : "—"}</strong>
          <small>{!cargando && esHoy && dia?.plan ? `${progreso.completadas} de ${progreso.total} actividades registradas` : "Selecciona hoy para consultar el avance"}</small></div>
        <div className={styles.anilloProgreso} style={{ "--avance-rutina": `${progresoHoy}%` } as React.CSSProperties} aria-hidden="true">
          <Icono nombre="diente" size={28}/>
        </div>
      </div>
      <div className={styles.resumenDias}><span className={styles.iconoResumen}><Icono nombre="calendario" size={27}/></span>
        <div className={styles.datoResumen}><span>Días con registros</span><strong>{cargando ? "—" : diasConRegistros}</strong><small>Días con actividad registrada</small></div></div>
      <div className={styles.resumenCompletos}><span className={styles.iconoResumen}><Icono nombre="escudo" size={27}/></span>
        <div className={styles.datoResumen}><span>Días completos</span><strong>{cargando ? "—" : diasCompletos}</strong><small>Según el plan registrado cada día</small></div></div>
    </div>
    {error && <div className={styles.error} role="alert"><p>{error}</p><button type="button" onClick={() => setIntento(n => n + 1)}>Volver a cargar</button></div>}
    <div className={styles.columnas}>
      <div className={styles.principal}>
        <section className={styles.tarjeta} aria-labelledby="rutina-dia-titulo">
          <div className={styles.tituloFila}>
            <div className={styles.tituloPlan}><span className={styles.planIcono}><Icono nombre="escudo" size={25}/></span><div><span className={styles.sobrelinea}>{dia?.origen === "personalizado" ? "Plan educativo aceptado" : "Hábitos preventivos"}</span><h2 id="rutina-dia-titulo">{dia?.plan?.title ?? "Rutina del día"}</h2></div></div>
            <div className={styles.fechaAcciones}>
            {!esHoy && <button type="button" className={styles.volverHoy} onClick={() => setFecha(hoy)}>Volver a hoy</button>}
            <label className={styles.selectorFecha}>Fecha
              <input type="date" value={fecha} max={hoy} onChange={evento => setFecha(evento.target.value)} aria-label="Elegir fecha de rutina" />
            </label></div>
          </div>
          {cargando ? <p className={styles.estado} role="status">Cargando tus actividades…</p> : error ?
            <p className={styles.estado} role="status">Tus actividades no están disponibles hasta recuperar la conexión.</p> : !dia?.plan ?
            <div className={styles.vacio}><strong>No hay una rutina disponible para esta fecha.</strong><p>Vuelve a consultar más tarde o elige otro día del historial.</p><button type="button" onClick={() => setIntento(n => n + 1)}>Reintentar</button></div> : <>
              <p className={styles.descripcion}>{dia.plan.description}</p>
              <div className={styles.progreso} aria-label={`Progreso diario: ${progreso.completadas} de ${progreso.total} actividades`}>
                <div className={styles.progresoTexto}><strong>Tu progreso</strong><span>{progreso.completadas} de {progreso.total} actividades · {progreso.porcentaje}%</span></div>
                <div className={styles.barra} role="progressbar" aria-valuemin={0} aria-valuemax={Math.max(progreso.total, 1)} aria-valuenow={progreso.completadas} aria-valuetext={`${progreso.porcentaje}% completado`}><span style={{ width: `${progreso.porcentaje}%` }} /></div>
              </div>
              {esHoy && <div className={styles.siguiente}>
                <div className={styles.siguienteContenido}><span className={styles.siguienteIcono}><Icono nombre="destello" size={26}/></span><div><span className={styles.sobrelinea}>Siguiente paso</span>
                  <strong>{siguiente ? siguiente.title : "¡Rutina completada!"}</strong>
                  <p>{siguiente ? "Te quedan " + pendientes.length + " actividades por registrar. Márcalas solo después de realizarlas." : "Todas las actividades de hoy están registradas."}</p>
                </div></div>
                {siguiente && guiaPorActividad(siguiente.activity_key) && <Link href={"/buenas-practicas?guia=" + guiaPorActividad(siguiente.activity_key)}>Ver cómo hacerlo ↗</Link>}
              </div>}
              {!esHoy && <p className={styles.soloLectura} role="status">El historial se consulta en modo de solo lectura.</p>}
              {MOMENTOS.map(momento => {
                const actividades = dia.actividades.filter(actividad => actividad.time_of_day === momento.clave);
                if (!actividades.length) return null;
                return <section className={styles.grupo} data-momento={momento.clave} key={momento.clave} aria-labelledby={`grupo-${momento.clave}`}>
                  <div className={styles.grupoEncabezado}><h3 id={`grupo-${momento.clave}`}><span className={styles.momentoIcono}><IconoMomento clave={momento.clave} /></span>{momento.titulo}</h3><span className={styles.contadorGrupo}>{actividades.filter(actividad=>dia.completadas.includes(actividad.id)).length} de {actividades.length} completadas</span></div>
                  <ul>{actividades.map(actividad => {
                    const marcada = dia.completadas.includes(actividad.id);
                    return <li key={actividad.id} className={marcada ? styles.actividadHecha : styles.actividad}>
                      <label><input type="checkbox" checked={marcada} disabled={!esHoy || !!guardando || cargando}
                        onChange={evento => void alternar(actividad.id, evento.target.checked)} aria-label={`${marcada ? "Desmarcar" : "Marcar"}: ${actividad.title}`} />
                        <span className={styles.casilla} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
                        <span className={styles.actividadTexto}><strong>{actividad.title}</strong><span>{actividad.description}</span></span>
                      </label>
                      {guiaPorActividad(actividad.activity_key) && <Link className={styles.enlaceGuia} href={"/buenas-practicas?guia=" + guiaPorActividad(actividad.activity_key)}>Consultar guía ↗</Link>}
                      {guardando === actividad.id && <span className={styles.guardando} role="status">Guardando…</span>}
                    </li>;
                  })}</ul>
                </section>;
              })}
            </>}
        </section>
        <SeguimientoRutinasPaciente />
        <section className={styles.ajustesAvisos} aria-labelledby="avisos-rutina-titulo">
          <span className={styles.avisosIcono} aria-hidden="true"><Icono nombre="destello" size={22} /></span>
          <div><h2 id="avisos-rutina-titulo">Avisos de Denti</h2>
            <p>Permite que Denti te salude y recuerde tus actividades cuando utilices DentaIA. No enviamos notificaciones fuera de la aplicación.</p>
          </div>
          <label><input type="checkbox" checked={avisosHabilitados} onChange={evento => {
            setAvisosHabilitados(evento.target.checked);
            if (usuario?.id) guardarPreferenciaAvisos(usuario.id, evento.target.checked);
          }} /><span className={styles.interruptor} aria-hidden="true"><i /></span> Activar avisos flotantes</label>
          {avisosHabilitados && <div className={styles.horariosAvisos}>
            <p>Configura desde qué hora Denti puede mostrarte recordatorios. Solo aparecen cuando usas DentaIA.</p>
            {([["manana", "Mañana"], ["tarde", "Tarde"], ["noche", "Noche"]] as const).map(([momento, titulo]) => <label key={momento}>{titulo}
              <input type="time" value={horarioAvisos[momento]} onChange={evento => {
                const nuevo = normalizarHorario({ ...horarioAvisos, [momento]: evento.target.value });
                setHorarioAvisos(nuevo);
                if (usuario?.id) guardarHorarioAvisos(usuario.id, nuevo);
              }} />
            </label>)}
            <label>Frecuencia
              <select value={horarioAvisos.frecuencia} onChange={evento => {
                const nuevo = { ...horarioAvisos, frecuencia: evento.target.value as HorarioAvisos["frecuencia"] };
                setHorarioAvisos(nuevo);
                if (usuario?.id) guardarHorarioAvisos(usuario.id, nuevo);
              }}>
                <option value="por_momento">Una vez por momento del día</option>
                <option value="una_vez">Una vez al día</option>
              </select>
            </label>
          </div>}
        </section>
        <p className={styles.nota}>Las rutinas se basan en actividades preventivas. La selección aceptada por ti no constituye tratamiento ni se genera automáticamente a partir de fotografías.</p>
      </div>

      <HistorialVisual fecha={fecha} hoy={hoy} registros={marcas} catalogo={catalogo} historial={historial} onFecha={setFecha} />
    </div>
  </section>;
}

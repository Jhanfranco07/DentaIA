"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSesion } from "@/features/cuenta/useSesion";
import {
  cargarCitasActivas, cargarComparticiones, compartirConCita, CONSENTIMIENTO_CITA, formatoFecha, retirarDeCita,
  type CitaActiva, type Comparticion, type TipoEvaluacion,
} from "./evaluaciones-cita";
import styles from "./compartir-cita.module.css";

const ESTADO_CITA: Record<string, string> = { requested: "pendiente de confirmación", confirmed: "confirmada", completed: "atendida" };

/** Comparte una evaluación guardada con el odontólogo de una cita real del paciente. */
export default function CompartirConCita({ kind, evaluationId }: { kind: TipoEvaluacion; evaluationId: string }) {
  const { usuario } = useSesion();
  const [citas, setCitas] = useState<CitaActiva[] | null>(null);
  const [comparticiones, setComparticiones] = useState<Comparticion[]>([]);
  const [cita, setCita] = useState("");
  const [acepta, setAcepta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");

  const recargar = useCallback(async () => {
    if (!usuario?.id) return;
    try {
      const [activas, compartidas] = await Promise.all([cargarCitasActivas(usuario.id), cargarComparticiones()]);
      setCitas(activas);
      setComparticiones(compartidas.filter(item => item.kind === kind && item.evaluationId === evaluationId));
    } catch { setAviso("No pudimos consultar tus citas."); setCitas([]); }
  }, [usuario?.id, kind, evaluationId]);

  useEffect(() => { void recargar(); }, [recargar]);

  async function compartir() {
    if (!cita || !acepta || ocupado) return;
    setOcupado(true); setAviso("");
    try {
      await compartirConCita(cita, [{ kind, id: evaluationId }]);
      setAviso("Listo. Tu odontólogo podrá verla cuando confirme la cita.");
      setCita(""); setAcepta(false);
      await recargar();
    } catch { setAviso("No pudimos compartir esta evaluación. Comprueba que la cita siga activa."); }
    finally { setOcupado(false); }
  }
  async function retirar(id: string) {
    setOcupado(true); setAviso("");
    try { await retirarDeCita(id); setAviso("Evaluación retirada de la cita."); await recargar(); }
    catch { setAviso("No pudimos retirarla. Inténtalo de nuevo."); }
    finally { setOcupado(false); }
  }

  const disponibles = (citas ?? []).filter(item => !comparticiones.some(c => c.appointmentId === item.id));
  return <div className={styles.bloque}>
    <h3>Compartir con mi odontólogo</h3>
    {comparticiones.map(item => <div className={styles.fila} key={item.id}>
      <span>Compartida con <strong>{item.odontologo}</strong> · cita del {item.fechaCita ? formatoFecha(item.fechaCita) : "—"} ({ESTADO_CITA[item.estadoCita] ?? item.estadoCita})</span>
      <button type="button" className={styles.secundario} disabled={ocupado} onClick={() => void retirar(item.id)}>Retirar</button>
    </div>)}
    {citas === null ? <p role="status">Consultando tus citas…</p>
      : disponibles.length ? <div className={styles.formulario}>
        <label>Cita
          <select value={cita} onChange={e => setCita(e.target.value)} disabled={ocupado}>
            <option value="">Elige una cita</option>
            {disponibles.map(item => <option key={item.id} value={item.id}>
              {item.odontologo} · {formatoFecha(item.fecha)}{item.hora ? " " + item.hora.slice(0, 5) : ""} · {ESTADO_CITA[item.estado]}
            </option>)}
          </select>
        </label>
        <label className={styles.consentimiento}><input type="checkbox" checked={acepta} onChange={e => setAcepta(e.target.checked)} disabled={ocupado} /> {CONSENTIMIENTO_CITA}</label>
        <button type="button" disabled={!cita || !acepta || ocupado} onClick={() => void compartir()}>Compartir evaluación</button>
      </div>
      : !comparticiones.length && <p>Para compartirla, primero <Link href="/panel/odontologos">solicita una cita con un odontólogo</Link>. También puedes adjuntarla al pedir la cita.</p>}
    {aviso && <p role="status">{aviso}</p>}
  </div>;
}

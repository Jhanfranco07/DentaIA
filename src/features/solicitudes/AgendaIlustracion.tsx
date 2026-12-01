import { Icono } from "@/components/Identidad";
import styles from "./agenda-ilustracion.module.css";

const DIAS = Array.from({ length: 21 }, (_, i) => i + 1);

/** Agenda decorativa en 3D para el encabezado de solicitudes (no muestra datos del paciente). */
export default function AgendaIlustracion() {
  return <div className={styles.agenda} aria-hidden="true">
    <div className={styles.hoja}>
      <span className={styles.anillas}><i /><i /></span>
      <span className={styles.cabecera}><Icono nombre="calendario" size={15} /> Tu agenda</span>
      <span className={styles.dias}>
        {DIAS.map(d => <i key={d} data-elegido={d === 12 || undefined} data-libre={[4, 9, 16, 18].includes(d) || undefined}>{d}</i>)}
      </span>
    </div>
    <span className={styles.ticket}>
      <span className={styles.ticketIcono}><Icono nombre="check" size={14} /></span>
      <span><strong>Solicitud enviada</strong><small>Pendiente de respuesta</small></span>
    </span>
    <span className={styles.reloj}><Icono nombre="reloj" size={18} /></span>
    <span className={styles.sombra} />
  </div>;
}

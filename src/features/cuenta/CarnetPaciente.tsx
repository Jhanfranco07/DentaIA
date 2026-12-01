import Tarjeta3D from "@/components/Tarjeta3D";
import { Icono } from "@/components/Identidad";
import styles from "./carnet-paciente.module.css";

/** Carnet decorativo del paciente en 3D con su nombre, correo y fecha de alta. */
export default function CarnetPaciente({ nombre, correo, desde }: { nombre: string; correo: string; desde?: string }) {
  const fecha = desde && !Number.isNaN(Date.parse(desde))
    ? new Date(desde).toLocaleDateString("es-PE", { month: "long", year: "numeric" }) : null;
  return <Tarjeta3D className={styles.carnet}>
    <span className={styles.cabecera}><span className={styles.logo}><Icono nombre="diente" size={16} /></span>DentaIA<em>Paciente</em></span>
    <span className={styles.cuerpo}>
      <span className={styles.avatar}>{nombre.slice(0, 1).toLocaleUpperCase("es")}</span>
      <span className={styles.datos}><strong>{nombre}</strong><small>{correo}</small></span>
    </span>
    <span className={styles.pie}><span>{fecha ? "Miembro desde " + fecha : "Cuenta DentaIA"}</span><i /><i /><i /></span>
  </Tarjeta3D>;
}

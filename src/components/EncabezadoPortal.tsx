import type { ReactNode } from "react";
import { Icono, type NombreIcono } from "./Identidad";
import styles from "./encabezado-portal.module.css";

/** Contorno de diente que se traza al entrar en la sección (pathLength=1 para animar el trazo). */
const CONTORNO_DIENTE = "M60 20C45 8 20 11 15 36c-3 19 6 34 10 55 3 18 6 37 16 39 10 1 10-26 19-30 9 4 9 31 19 30 10-2 13-21 16-39 4-21 13-36 10-55C100 11 75 8 60 20Z";

/** Cabecera común de las secciones del portal: misma jerarquía, colores y espaciado en todas las páginas. */
export default function EncabezadoPortal({ etiqueta, titulo, descripcion, icono = "diente", acciones, ilustracion, children }: {
  etiqueta: string;
  titulo: ReactNode;
  descripcion?: ReactNode;
  icono?: NombreIcono;
  acciones?: ReactNode;
  /** Sustituye al diente trazado por una ilustración propia del módulo. */
  ilustracion?: ReactNode;
  children?: ReactNode;
}) {
  return <header className={styles.encabezado}>
    <span className={styles.barrido} aria-hidden="true" />
    <div className={styles.texto}>
      <span className={styles.etiqueta}>{etiqueta}</span>
      <h1>{titulo}</h1>
      {descripcion && <p>{descripcion}</p>}
      {acciones && <div className={styles.acciones}>{acciones}</div>}
      {children}
    </div>
    {ilustracion ? <div className={styles.lateral}>{ilustracion}</div> : <DienteTrazado icono={icono} />}
  </header>;
}

/** Ilustración de cabecera: contorno de diente que se dibuja al entrar, con el icono de la sección. */
export function DienteTrazado({ icono, className }: { icono?: NombreIcono; className?: string }) {
  return <div className={`${styles.ilustracion} ${className ?? ""}`} aria-hidden="true">
    <svg className={styles.diente} viewBox="0 0 120 140" fill="none">
      <path className={styles.dienteRelleno} d={CONTORNO_DIENTE} />
      <path className={styles.dienteTrazo} d={CONTORNO_DIENTE} pathLength={1} />
      <path className={styles.dienteBrillo} d="M34 34c4-9 13-12 21-9" pathLength={1} />
    </svg>
    {icono && <span className={styles.icono}><Icono nombre={icono} size={22} /></span>}
  </div>;
}

/** Estilos de botones del encabezado, para enlaces o botones que pase cada página. */
export const accionesEncabezado = { primaria: styles.accionPrimaria, secundaria: styles.accionSecundaria, indicadores: styles.indicadores };

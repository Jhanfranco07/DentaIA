import Link from "next/link";
import EncabezadoPortal, { accionesEncabezado } from "@/components/EncabezadoPortal";
import { Icono, type NombreIcono } from "@/components/Identidad";
import PremiumHistory from "@/features/premium-vision/PremiumHistory";
import HistorialSmile from "./HistorialSmile";
import styles from "./mis-resultados.module.css";

/** Tarjeta de ejemplo (no son datos del paciente) que muestra cómo se ve una evaluación. */
function TarjetaEjemplo() {
  return <div className={styles.ejemplo} aria-hidden="true">
    <div className={styles.ejemploTarjeta}>
      <span className={styles.ejemploCabecera}><Icono nombre="reporte" size={16} /> Vista de ejemplo</span>
      <div className={styles.medidores}>
        {[{ nombre: "Tonalidad", valor: 78 }, { nombre: "Cobertura", valor: 92 }].map((m, i) => <span key={m.nombre} className={styles.medidor} style={{ "--valor": m.valor, "--i": i } as React.CSSProperties}>
          <svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" /><circle cx="22" cy="22" r="18" pathLength={100} /></svg>
          <strong>{m.valor}%</strong><small>{m.nombre}</small>
        </span>)}
      </div>
      <span className={styles.barras}><i /><i /><i /></span>
    </div>
    <span className={styles.ejemploChip}><Icono nombre="escudo" size={14} /> Orientativo</span>
  </div>;
}

const PASOS: { icono: NombreIcono; titulo: string; texto: string }[] = [
  { icono: "camara", titulo: "Evalúa tu sonrisa", texto: "Prepara una fotografía y obtén una orientación visual en segundos." },
  { icono: "reloj-lista", titulo: "Guarda y compara", texto: "Con tu autorización, guarda evaluaciones y compara dos fechas entre sí." },
  { icono: "escudo", titulo: "Comparte si quieres", texto: "Tú decides qué evaluaciones ve tu odontólogo y puedes retirarlas cuando quieras." },
];

export default function MisResultados() {
  return <section className={styles.pagina}>
    <EncabezadoPortal etiqueta="Seguimiento personal" titulo="Mis resultados"
      descripcion="Consulta tus evaluaciones y administra qué resultados compartes con tu odontólogo."
      ilustracion={<TarjetaEjemplo />}
      acciones={<>
        <Link href="/analisis" className={accionesEncabezado.primaria}>Nueva evaluación</Link>
        <Link href="/panel/odontologos" className={accionesEncabezado.secundaria}>Buscar odontólogo</Link>
      </>} />

    <ol className={styles.pasos} aria-label="Cómo funciona tu historial">
      {PASOS.map((paso, i) => <li key={paso.titulo} style={{ "--i": i } as React.CSSProperties}>
        <span className={styles.pasoIcono}><Icono nombre={paso.icono} size={22} /></span>
        <span className={styles.pasoNumero}>{i + 1}</span>
        <strong>{paso.titulo}</strong>
        <p>{paso.texto}</p>
      </li>)}
    </ol>

    <div className={styles.distribucion}>
      <div className={styles.historial}><HistorialSmile /><PremiumHistory /></div>
      <aside className={styles.lateral} aria-label="Próximos pasos">
        <h2>Próximos pasos</h2>
        <Link href="/analisis" className={styles.accion}><span><Icono nombre="camara" size={20} /></span><span><strong>Nueva evaluación</strong><small>Sigue la guía de fotografía.</small></span><Icono nombre="flecha" size={17} /></Link>
        <Link href="/panel/odontologos" className={styles.accion}><span><Icono nombre="usuarios" size={20} /></span><span><strong>Buscar odontólogo</strong><small>Comparte resultados con un profesional.</small></span><Icono nombre="flecha" size={17} /></Link>
        <Link href="/buenas-practicas" className={styles.accion}><span><Icono nombre="diente" size={20} /></span><span><strong>Buenas prácticas</strong><small>Guías para tu cuidado diario.</small></span><Icono nombre="flecha" size={17} /></Link>
        <div className={styles.consejo}>
          <Icono nombre="destello" size={18} />
          <p>Para comparar dos fechas, toma las fotos con la misma luz y distancia. Así las diferencias reflejan cambios reales y no de la cámara.</p>
        </div>
      </aside>
    </div>
  </section>;
}

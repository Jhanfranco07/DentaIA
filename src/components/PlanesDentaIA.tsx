import Link from "next/link";
import { PLAN_PREMIUM_MENSUAL } from "@/lib/stripe/plan";
import { Icono } from "./Identidad";
import AperturaPlanes from "./AperturaPlanes";
import styles from "./planes-dentaia.module.css";

const precio = (PLAN_PREMIUM_MENSUAL.amount / 100).toFixed(2);
const comparacion = [
  ["Análisis de tonalidad por regiones (Smile V17)", "Incluido", "Incluido"],
  ["Mis resultados: guardar y comparar evaluaciones", "Incluido", "Incluido"],
  ["Rutinas y acompañamiento por voz de Denti", "Incluido", "Incluido"],
  ["Directorio y citas con adjunto de evaluaciones", "Incluido", "Incluido"],
  ["Análisis multimodelo: piezas y posibles hallazgos", "—", "Incluido"],
  ["Historial Premium y seguimiento longitudinal", "—", "Incluido"],
  ["Compartir resultados Premium con tu odontólogo", "—", "Incluido"],
];

export default function PlanesDentaIA() {
  return <section className={styles.section} id="planes" aria-labelledby="planes-titulo">
    <div className={`${styles.layout} public-wrap`}>
    <div className={styles.intro} data-reveal>
      <p className="public-label">Planes DentaIA</p>
      <h2 className="public-title" id="planes-titulo">Empieza gratis, explora Premium</h2>
      <p>Elige según lo que necesitas hoy y compara qué incluye cada plan.</p>
    </div>
    <AperturaPlanes className={styles.grid}>
      <div className={styles.cardSlot}>
      <div className={styles.cardStage}><div className={styles.cardFloat}>
      <article className={styles.card}>
        <h3>Gratis</h3>
        <p className={styles.price}>S/ 0 <small>/ siempre</small></p>
        <p>Accede a las herramientas esenciales de DentaIA.</p>
        <ul>
          <li><Icono nombre="check" size={18} /> Cuenta y espacio personal del paciente</li>
          <li><Icono nombre="check" size={18} /> Análisis de tonalidad de tu sonrisa por regiones con IA</li>
          <li><Icono nombre="check" size={18} /> Mis resultados para guardar y comparar tus evaluaciones</li>
          <li><Icono nombre="check" size={18} /> Rutinas y acompañamiento por voz con Denti</li>
          <li><Icono nombre="check" size={18} /> Directorio odontológico y citas con tus evaluaciones adjuntas</li>
        </ul>
        <Link className="action action-secondary" href="/cuenta?modo=registro">Comenzar gratis <Icono nombre="flecha" size={16} /></Link>
      </article>
      </div></div>
      </div>
      <div className={styles.cardSlot}>
      <div className={styles.cardStage}><div className={styles.cardFloat}>
      <article className={`${styles.card} ${styles.featured} public-inverse`}>
        <h3>Premium</h3>
        <p className={styles.price}>S/ {precio} <small>/ mes</small></p>
        <p>Suscripción de demostración con Stripe Sandbox.</p>
        <ul>
          <li><Icono nombre="check" size={18} /> Todo lo incluido en Gratis</li>
          <li><Icono nombre="check" size={18} /> Análisis multimodelo: segmentación de piezas y posibles signos de caries, cálculo, gingivitis y más</li>
          <li><Icono nombre="check" size={18} /> Historial Premium con seguimiento de tus evaluaciones en el tiempo</li>
          <li><Icono nombre="check" size={18} /> Comparte tus resultados Premium con tu odontólogo, con tu consentimiento</li>
        </ul>
        <Link className="action" href="/premium?iniciar=1">Elegir Premium <Icono nombre="flecha" size={16} /></Link>
        <small className={styles.nota}>Pago de prueba. Stripe Sandbox no realiza cobros reales.</small>
      </article>
      </div></div>
      </div>
    </AperturaPlanes>
    <div className={styles.details} data-reveal>
      <h3 id="planes-comparacion">Compara los planes</h3>
      <table aria-labelledby="planes-comparacion">
        <thead><tr><th scope="col">Función</th><th scope="col">Gratis</th><th scope="col">Premium</th></tr></thead>
        <tbody>{comparacion.map(([funcion, gratis, premium]) => <tr key={funcion}><th scope="row">{funcion}</th><td>{gratis}</td><td>{premium}</td></tr>)}</tbody>
      </table>
    </div>
    <div className={styles.steps} data-reveal>
      <h3>Cómo probar Premium</h3>
      <ol>
        <li>Regístrate o inicia sesión con tu cuenta de paciente.</li>
        <li>Si te registras, confirma tu correo y continúa al pago de prueba.</li>
        <li>Vuelve a DentaIA. El plan se activa tras la confirmación del pago de prueba.</li>
      </ol>
      <p className={styles.nota}>Las evaluaciones automatizadas son orientativas y no sustituyen la atención odontológica.</p>
    </div>
    </div>
  </section>;
}

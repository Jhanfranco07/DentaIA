"use client";

import { Fragment } from "react";
import Link from "next/link";
import { DienteTrazado } from "@/components/EncabezadoPortal";
import { Icono } from "@/components/Identidad";
import MisSolicitudes from "@/features/solicitudes/MisSolicitudes";
import { useSesion } from "@/features/cuenta/useSesion";
import { useNombrePerfil } from "@/features/cuenta/useNombrePerfil";
import { saludoDenti } from "@/features/asistente/avisos";
import EstadoPanel from "./EstadoPanel";
import ClinicaPanel from "./ClinicaPanel";
import ResumenRutinaPanel from "@/features/rutinas/ResumenRutinaPanel";
import ResumenPanel from "./ResumenPanel";
import PreguntaDenti from "./PreguntaDenti";
import styles from "./panel.module.css";

const fechaHoy = () => new Intl.DateTimeFormat("es-PE", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Lima" }).format(new Date());
const horaLima = () => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "America/Lima" }).format(new Date()));

export default function PanelPaciente() {
  const { usuario, cargando, errorSesion, verificar } = useSesion();
  const nombre = useNombrePerfil(usuario);
  const primerNombre = usuario ? nombre.trim().split(/\s+/)[0] : "";
  const saludo = saludoDenti(horaLima()).replace(/[¡!]/g, "");

  return <section className={styles.pagina}>
    <header className={styles.cabecera}>
      <div className={styles.cabeceraTexto}>
        <span className={styles.etiqueta}><span className={styles.fecha}>{fechaHoy()}</span></span>
        <h1>{primerNombre ? `${saludo}, ${primerNombre}` : "Bienvenido a DentaIA"}</h1>
        <p>Revisa tu rutina, tus solicitudes y los próximos pasos de tu cuidado dental. Si tienes una duda, Denti te responde al instante.</p>
        {usuario && <PreguntaDenti />}
        <div className={styles.accionesCabecera}>
          <Link href="/panel/odontologos" className={styles.accionSecundaria}><Icono nombre="usuarios" size={17} /> Explorar odontólogos</Link>
          <Link href="/analisis" className={styles.accionSecundaria}><Icono nombre="camara" size={17} /> Preparar fotografía</Link>
        </div>
      </div>
      <DienteTrazado icono="destello" className={styles.ilustracionHero} />
    </header>

    {cargando ? <EstadoPanel tipo="cargando" titulo="Comprobando tu sesión…" /> : errorSesion ?
      <EstadoPanel tipo="error" titulo="No pudimos comprobar tu sesión." accion={<button type="button" className={styles.boton} onClick={() => void verificar()}>Reintentar sesión</button>} /> : !usuario ?
        <EstadoPanel tipo="vacio" titulo="Inicia sesión para acceder a tu panel." accion={<Link href="/cuenta" className={styles.enlace}>Ir a mi perfil</Link>}>No se muestran datos personales sin sesión.</EstadoPanel> : <Fragment key={usuario.id}>
          <ResumenPanel />
          <div className={styles.contenidoPanel}>
            <div className={styles.columnaPrincipal}>
              <ResumenRutinaPanel />
              <div className={styles.actividad}><MisSolicitudes compacto /></div>
            </div>
            <aside className={styles.proximosPasos} aria-labelledby="proximos-pasos-titulo">
              <div className={styles.proximosEncabezado}>
                <h2 id="proximos-pasos-titulo">Acciones rápidas</h2>
                <p>Lo que puedes hacer ahora.</p>
              </div>
              <Link href="/analisis" className={`${styles.paso} ${styles.pasoDestacado}`}>
                <span className={styles.pasoIcono}><Icono nombre="camara" size={20} /></span>
                <span><strong>Preparar una fotografía</strong><small>Sigue la guía para una imagen clara y útil.</small></span>
                <Icono nombre="flecha" size={17} />
              </Link>
              <Link href="/fotografias" className={styles.paso}>
                <span className={styles.pasoIcono}><Icono nombre="imagen" size={20} /></span>
                <span><strong>Mis fotografías</strong><small>Consulta o elimina las que guardaste.</small></span>
                <Icono nombre="flecha" size={17} />
              </Link>
              <Link href="/buenas-practicas" className={styles.paso}>
                <span className={styles.pasoIcono}><Icono nombre="escudo" size={20} /></span>
                <span><strong>Buenas prácticas</strong><small>Guías y ejercicios para tu salud bucal.</small></span>
                <Icono nombre="flecha" size={17} />
              </Link>
              <Link href="/cuenta?perfil=1" className={styles.paso}>
                <span className={styles.pasoIcono}><Icono nombre="persona" size={20} /></span>
                <span><strong>Mi perfil</strong><small>Revisa los datos de tu cuenta.</small></span>
                <Icono nombre="flecha" size={17} />
              </Link>
              <p className={styles.avisoMotor}><Icono nombre="privacidad" size={16} /> El análisis con IA aún no está disponible. No se generan diagnósticos automatizados.</p>
            </aside>
          </div>
          <section className={styles.premiumUpsell} aria-label="Descubre DentaIA Premium">
            <span className={styles.premiumIcono} aria-hidden="true"><Icono nombre="destello" size={22} /></span>
            <div><span className={styles.premiumLabel}>DentaIA Premium</span><h2>Más seguimiento para tu sonrisa</h2><p>Evaluaciones adicionales y seguimiento ampliado. Suscripción de prueba desde S/ 14.90 al mes; las funciones avanzadas siguen en desarrollo.</p></div>
            <Link href="/premium" className={styles.premiumLink}>Descubrir Premium <Icono nombre="flecha" size={17} /></Link>
          </section>
          <details className={styles.detalleClinico}><summary><Icono nombre="llave" size={17} /> Autorizaciones e historial clínico</summary><ClinicaPanel /></details>
        </Fragment>}
  </section>;
}

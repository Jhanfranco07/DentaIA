
import FormularioSolicitud from "@/features/solicitudes/FormularioSolicitud";
import MisSolicitudes from "@/features/solicitudes/MisSolicitudes";
import styles from "@/features/solicitudes/solicitudes.module.css";
import AccesoRol from "@/features/autorizacion/AccesoRol";
import EncabezadoPortal, { accionesEncabezado } from "@/components/EncabezadoPortal";
import AgendaIlustracion from "@/features/solicitudes/AgendaIlustracion";

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ odontologo?: string }> }) {
  const { odontologo } = await searchParams;
  return <AccesoRol rolesRequeridos={["paciente"]} modulo="las solicitudes del paciente">
    <section className={styles.contenedor}>
      <EncabezadoPortal etiqueta="Solicitudes odontológicas" titulo="Gestiona tus solicitudes" icono="calendario"
        descripcion="Selecciona un profesional, registra una solicitud de demostración y consulta su estado. Los perfiles son ficticios y no se confirman citas clínicas reales."
        ilustracion={<AgendaIlustracion />}
        acciones={<a href="#nueva-solicitud" className={accionesEncabezado.primaria}>Nueva solicitud</a>} />

      <div className={styles.distribucionSolicitudes}>
        <div className={styles.columnaSolicitudes}><MisSolicitudes /></div>
        <aside className={styles.columnaFormulario} id="nueva-solicitud" aria-label="Nueva solicitud">
          {odontologo && <FormularioSolicitud odontologoInicial={odontologo} />}
          {!odontologo && <FormularioSolicitud />}
        </aside>
      </div>
    </section>
  </AccesoRol>;
}

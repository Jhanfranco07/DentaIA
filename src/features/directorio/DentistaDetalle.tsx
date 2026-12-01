"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { formatearPrecio, textoOpcional } from "./formato";
import type { Dentista, DemoLocationPublica, MarcadorConsultorio, UbicacionPublica } from "./tipos";
import styles from "./directorio.module.css";
import { enlaceSolicitud } from "@/lib/navegacion";
import dynamic from "next/dynamic";
import ServiciosPublicados from "./ServiciosPublicados";
import ResenasOdontologo from "./ResenasOdontologo";
import ContactoDirecto from "./ContactoDirecto";
import ValoracionPerfil from "./ValoracionPerfil";
import mapStyles from "./mapa-directorio.module.css";
import { AVISO_PERFILES_DEMO, completarCatalogoDemo, perfilDemo } from "./catalogo-demo";
import AvatarOdontologo, { tratamientoDemo } from "./AvatarOdontologo";
import { perfilQa, esPerfilQa } from "./qa-preview";
import { AVISO_ACADEMICO, cargarOdontologosAcademicos, ETIQUETA_ACADEMICA } from "./academico";

const MapaDirectorio = dynamic(() => import("./MapaDirectorio"), { ssr: false, loading: () => <div className={mapStyles.contenedorMapa} role="status">Cargando mapa…</div> });

type Carga =
  | { estado: "cargando" }
  | { estado: "error"; mensaje: string }
  | { estado: "noEncontrado" }
  | { estado: "listo"; dentista: Dentista; ubicaciones: UbicacionPublica[]; ubicacionesDisponibles: boolean };

export default function DentistaDetalle({ id, baseDirectorio = "/directorio", qaPreview = false }: { id: string; baseDirectorio?: string; qaPreview?: boolean }) {
  const [carga, setCarga] = useState<Carga>({ estado: "cargando" });
  const [intento, setIntento] = useState(0);
  const [academico, setAcademico] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void cargarOdontologosAcademicos(controller.signal).then(ids => { if (!controller.signal.aborted) setAcademico(ids.has(id)); });
    return () => controller.abort();
  }, [id]);
  const [reservaHabilitada, setReservaHabilitada] = useState(false);
  const serviciosIlustrativos = carga.estado === "listo" && carga.dentista.is_demo
    ? perfilDemo(carga.dentista.id)?.serviciosIlustrativos
    : undefined;

  useEffect(() => {
    let cancelado = false;
    async function cargar() {
      const qa = perfilQa(id);
      if (qa) {
        if (!cancelado) setCarga({ estado: "listo", dentista: qa, ubicaciones: qa.ubicaciones, ubicacionesDisponibles: true });
        return;
      }
      const demo = perfilDemo(id);
      if (demo) {
        let referencias: DemoLocationPublica[] = [];
        let ubicacionesDisponibles = false;
        try {
          const respuesta = await getSupabaseBrowserClient().from("directory_demo_locations")
            .select("id,slug,name,district,city,country,latitude,longitude,is_demo,is_published,requests_enabled,public_label")
            .eq("slug", demo.slug).eq("is_demo", true).eq("is_published", true).eq("requests_enabled", false).maybeSingle();
          ubicacionesDisponibles = !respuesta.error;
          if (respuesta.data && ubicacionesDisponibles) referencias = [respuesta.data];
        } catch {
          // La ficha de ejemplo se puede consultar sin el servicio de ubicaciones.
        }
        if (cancelado) return;
        const ficha = completarCatalogoDemo(referencias).find(perfil => perfil.id === demo.id);
        if (ficha) setCarga({ estado: "listo", dentista: ficha, ubicaciones: ficha.ubicaciones, ubicacionesDisponibles });
        return;
      }

      try {
        const client = getSupabaseBrowserClient();
        const { data, error } = await client
          .from("dentists")
          .select("*")
          .eq("id", id)
          .eq("is_active", true)
          .maybeSingle();
        if (cancelado) return;
        // 22P02: el texto de la URL no es un UUID válido, así que ese perfil no existe.
        if (error && error.code === "22P02") setCarga({ estado: "noEncontrado" });
        else if (error) setCarga({ estado: "error", mensaje: error.message });
        else if (!data) setCarga({ estado: "noEncontrado" });
        else {
          const respuestaUbicaciones = await client.from("dentist_public_locations")
            .select("id,dentist_id,practice_name,practice_address,latitude,longitude,created_at")
            .eq("dentist_id", data.id);
          if (cancelado) return;
          setCarga({
            estado: "listo",
            dentista: data,
            ubicaciones: (respuestaUbicaciones.data ?? []) as UbicacionPublica[],
            ubicacionesDisponibles: !respuestaUbicaciones.error,
          });
        }
      } catch (e) {
        if (cancelado) return;
        setCarga({ estado: "error", mensaje: e instanceof Error ? e.message : "Error desconocido." });
      }
    }
    cargar();
    return () => { cancelado = true; };
  }, [id, intento, qaPreview]);

  useEffect(() => {
    let activo = true;
    if (carga.estado !== "listo" || carga.dentista.is_demo) {
      return;
    }
    const idDentista = carga.dentista.id;
    void getSupabaseBrowserClient().rpc("contacto_odontologo_autorizado", {
      p_dentist_id: idDentista, p_propietario: false,
    }).then(({ data, error }) => {
      if (activo) setReservaHabilitada(!error && data === true);
    });
    return () => { activo = false; };
  }, [carga]);

  function reintentar() {
    setCarga({ estado: "cargando" });
    setIntento(n => n + 1);
  }

  return (
    <section className={styles.pagina} data-vista={baseDirectorio === "/panel/odontologos" ? "paciente-perfil" : "publico-perfil"}>
      <nav aria-label="Navegación de perfil" className={styles.retorno}><Link href={baseDirectorio} className={styles.volver}>← Volver al directorio</Link></nav>

      {carga.estado === "cargando" && (
        <div className={styles.aviso} role="status" aria-live="polite">Cargando perfil…</div>
      )}

      {carga.estado === "error" && (
        <div className={`${styles.aviso} ${styles.avisoError}`} role="alert">
          <strong>No pudimos cargar este perfil.</strong>
          <p>Revisa tu conexión y vuelve a intentarlo.</p>
          <button type="button" className={styles.boton} onClick={reintentar}>Reintentar</button>
        </div>
      )}

      {carga.estado === "noEncontrado" && (
        <div className={styles.aviso} role="status">
          <strong>No encontramos este profesional.</strong>
          <p>Puede que el enlace no sea correcto o que el perfil ya no esté activo.</p>
        </div>
      )}

      {carga.estado === "listo" && (
        <article className={styles.detalle}>
          <div className={styles.contenedorAvatarGrande}><AvatarOdontologo id={carga.dentista.id} name={carga.dentista.name} initials={carga.dentista.initials} avatarColor={carga.dentista.avatar_color} /></div>
          <div className={styles.cuerpo}>
            {carga.dentista.is_demo && (academico
              ? <><span className={styles.ficticio}>{ETIQUETA_ACADEMICA}</span><p className={styles.avisoDemo}>{AVISO_ACADEMICO}</p></>
              : <><span className={styles.ficticio}>Perfil ficticio · Sin atención real</span><p className={styles.avisoDemo}>{AVISO_PERFILES_DEMO}</p></>)}
            <h1>{esPerfilQa(carga.dentista.id) ? "" : tratamientoDemo(carga.dentista.id)}{textoOpcional(carga.dentista.name, "Nombre no disponible")}</h1>
            <p className={styles.especialidad}>
              {textoOpcional(carga.dentista.specialty, "Especialidad no indicada")}
            </p>
            {!carga.dentista.is_demo && <ValoracionPerfil dentistId={carga.dentista.id} />}

            <dl className={styles.datos}>
              <div>
                <dt>Distrito</dt>
                <dd>{textoOpcional(carga.dentista.district, "No indicado")}</dd>
              </div>
              {!carga.dentista.is_demo && <div>
                <dt>Precio de consulta</dt>
                <dd>{formatearPrecio(carga.dentista.consultation_price, carga.dentista.currency)}</dd>
              </div>}
              <div>
                <dt>{carga.dentista.is_demo ? "Centro geográfico de referencia" : "Consultorio"}</dt>
                <dd>{carga.ubicaciones.length ? carga.ubicaciones.map(u => u.practice_name).join(", ") : carga.ubicacionesDisponibles ? "No registrado" : "No disponible en este entorno"}</dd>
              </div>
              <div>
                <dt>Dirección</dt>
                <dd>{carga.ubicaciones.length ? carga.ubicaciones.map(u => u.practice_address).join(" · ") : carga.ubicacionesDisponibles ? "Ubicación no registrada" : "No disponible en este entorno"}</dd>
              </div>
            </dl>

            <h2>{carga.dentista.is_demo && !esPerfilQa(carga.dentista.id) ? "Acerca del perfil ficticio" : "Acerca del profesional"}</h2>
            <p>{textoOpcional(carga.dentista.description, "Este profesional aún no ha publicado una descripción.")}</p>

            {carga.dentista.is_demo && !esPerfilQa(carga.dentista.id) ? <section aria-labelledby="titulo-servicios-perfil">
              <h2 id="titulo-servicios-perfil">Servicios</h2>
              {serviciosIlustrativos?.length ? (
                <>
                  <p>Ejemplos ilustrativos para la demostración. Este perfil ficticio no ofrece atención real. Los ejemplos no corresponden al centro geográfico de referencia.</p>
                  <ul>
                    {serviciosIlustrativos.map(servicio => <li key={servicio}>{servicio}</li>)}
                  </ul>
                </>
              ) : (
                <p>Este perfil ficticio no ofrece servicios ni atención real.</p>
              )}
            </section> : <>{esPerfilQa(carga.dentista.id) && <p className={styles.nota}>Servicios y tarifas de prueba, creados para validar DentaIA. No representan una oferta real ni permiten reservar una atención.</p>}<ServiciosPublicados key={carga.dentista.id} dentistId={carga.dentista.id} /></>}

            {carga.dentista.is_demo && <p className={styles.nota}>
              {carga.ubicaciones.length
                ? "El profesional es ficticio. El establecimiento indicado es una referencia independiente; no se afirma una relación laboral ni se ofrecen citas desde DentaIA."
                : "Este perfil es ficticio y no tiene una dirección de consultorio publicada. El distrito declarado no equivale a una ubicación exacta ni implica disponibilidad de atención."}
            </p>}
            {carga.dentista.is_demo && academico && <Link className={styles.solicitar} href={enlaceSolicitud(carga.dentista.id)}>Solicitar cita de práctica</Link>}
            {carga.dentista.is_demo && !academico && !perfilDemo(carga.dentista.id) && !esPerfilQa(carga.dentista.id) && <Link className={styles.solicitar} href={enlaceSolicitud(carga.dentista.id)}>Solicitud de demostración</Link>}
            {!carga.dentista.is_demo && <section className={styles.reservarProfesional} aria-label="Gestión de citas">
              <div><strong>Atención y citas</strong>
                <p>{reservaHabilitada ? "Envía una solicitud de cita. El odontólogo debe confirmar la fecha antes de considerarla reservada." : "Las solicitudes se habilitarán cuando este profesional tenga una cuenta y consultorio verificados."}</p>
              </div>
              {reservaHabilitada && <Link className={styles.solicitar} href={enlaceSolicitud(carga.dentista.id)}>Solicitar cita en DentaIA ↗</Link>}
            </section>}
            {carga.ubicaciones.length ? <section className={styles.ubicacionPerfil} aria-labelledby="titulo-ubicacion-perfil"><div><h2 id="titulo-ubicacion-perfil">{carga.dentista.is_demo ? "Ubicación geográfica de referencia" : "Consultorios publicados"}</h2><p>{esPerfilQa(carga.dentista.id) ? "Marcador esquemático para probar el mapa. No indica dónde atiende este odontólogo ni representa un consultorio real." : carga.dentista.is_demo ? "Dirección y coordenadas procedentes de una ficha pública; no confirman disponibilidad actual ni vinculación con el profesional ficticio." : "La distancia desde tu dispositivo solo se calcula si tú das permiso en el directorio."}</p><ul>{carga.ubicaciones.map(ubicacion => <li key={ubicacion.id}><strong>{ubicacion.practice_name}</strong><p>{ubicacion.practice_address}</p>{!carga.dentista.is_demo && <a href={`https://www.openstreetmap.org/directions?to=${ubicacion.latitude}%2C${ubicacion.longitude}`} target="_blank" rel="noopener noreferrer">Cómo llegar en OpenStreetMap ↗</a>}</li>)}</ul></div><MapaDirectorio ubicaciones={carga.dentista.is_demo ? carga.ubicaciones.map(ubicacion => ({ id: ubicacion.id, slug: carga.dentista.slug, name: ubicacion.practice_name, district: carga.dentista.district, city: "Lima", country: "Perú", latitude: ubicacion.latitude, longitude: ubicacion.longitude, public_label: esPerfilQa(carga.dentista.id) ? "Referencia visual; no es una dirección de atención" : "DEMO — Clínica ficticia, no ofrece atención real", tipo: "demo" as const, dentist_id: carga.dentista.id })) : carga.ubicaciones.map(ubicacion => ({ ...ubicacion, tipo: "consultorio" as const, dentista: { id: carga.dentista.id, name: carga.dentista.name, is_demo: carga.dentista.is_demo } })) satisfies MarcadorConsultorio[]} ubicacion={null} basePerfil={baseDirectorio} modoPaciente={baseDirectorio === "/panel/odontologos"} /></section> : carga.dentista.is_demo && carga.ubicacionesDisponibles
              ? <section className={styles.sinUbicacionPerfil} aria-label="Situación de la ubicación">
                  <strong>Sin consultorio publicado en {textoOpcional(carga.dentista.district, "el distrito indicado")}</strong>
                  <p>El distrito es informativo. No hay dirección ni coordenadas asociadas a este perfil ficticio, por lo que no se inventa un marcador exacto en el mapa.</p>
                  <Link href={baseDirectorio}>Explorar otras ubicaciones de referencia</Link>
                </section>
              : <p className={styles.nota}>{carga.ubicacionesDisponibles ? "Ubicación no registrada. Este perfil no se coloca en el mapa." : "El servicio de ubicaciones aún no está disponible en este entorno."}</p>}
            {!carga.dentista.is_demo && !esPerfilQa(carga.dentista.id) && <><ContactoDirecto dentistId={carga.dentista.id} nombre={carga.dentista.name} /><ResenasOdontologo dentistId={carga.dentista.id} /></>}
          </div>
        </article>
      )}
    </section>
  );
}

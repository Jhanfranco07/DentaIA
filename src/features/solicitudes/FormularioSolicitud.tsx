"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import type { Tables } from "@/lib/supabase/database.types";

import { useSesion } from "@/features/cuenta/useSesion";
import { validarSolicitud } from "./validaciones";
import styles from "./solicitudes.module.css";
import Link from "next/link";
import { Icono } from "@/components/Identidad";
import { enlaceSolicitud } from "@/lib/navegacion";
import AdjuntarEvaluaciones, { type Seleccion } from "./AdjuntarEvaluaciones";
import { compartirConCita } from "./evaluaciones-cita";
import { cargarOdontologosAcademicos, soyCuentaAcademica } from "@/features/directorio/academico";

type Odontologo = Pick<
  Tables<"dentists">,
  "id" | "name" | "specialty" | "district" | "is_demo"
>;

export default function FormularioSolicitud({ odontologoInicial = "" }: { odontologoInicial?: string }) {
  const [nombre, setNombre] = useState("");
  const [correo, setCorreo] = useState("");
  const [fecha, setFecha] = useState("");
  const [hora, setHora] = useState("");
  const [mensaje, setMensaje] = useState("");

  const [fechaMinima, setFechaMinima] = useState("");

  const [odontologos, setOdontologos] = useState<Odontologo[]>([]);
  const [odontologoId, setOdontologoId] = useState("");
  const [cargandoOdontologos, setCargandoOdontologos] = useState(true);
  const [errorOdontologos, setErrorOdontologos] = useState("");

  const { usuario, cargando: cargandoSesion, errorSesion } = useSesion();
  const [guardando, setGuardando] = useState(false);
  const [errorRegistro, setErrorRegistro] = useState("");
  const [exitoRegistro, setExitoRegistro] = useState("");
  const [adjuntos, setAdjuntos] = useState<Seleccion>({ items: [], acepta: false });
  const [academicos, setAcademicos] = useState<Set<string>>(() => new Set());
  const [cuentaAcademica, setCuentaAcademica] = useState(false);
  // Perfil ficticio habilitado para la demostración académica: sigue el flujo completo de una cita.
  const elegido = odontologos.find(d => d.id === odontologoId);
  const esAcademico = Boolean(elegido?.is_demo && academicos.has(elegido.id));
  const admiteCita = elegido?.is_demo === false || esAcademico;

  useEffect(() => {
    let activo = true;
    void Promise.all([cargarOdontologosAcademicos(), usuario ? soyCuentaAcademica() : Promise.resolve(false)])
      .then(([ids, propia]) => { if (activo) { setAcademicos(ids); setCuentaAcademica(propia); } });
    return () => { activo = false; };
  }, [usuario]);

  useEffect(() => {
    const ahora = new Date();
    const anio = ahora.getFullYear();
    const mes = String(ahora.getMonth() + 1).padStart(2, "0");
    const dia = String(ahora.getDate()).padStart(2, "0");

    setFechaMinima(`${anio}-${mes}-${dia}`);
  }, []);

  useEffect(() => {
    let activo = true;
    setCargandoOdontologos(true);
    setErrorOdontologos("");

    async function cargarOdontologos() {
      try {
        const { data, error } = await getSupabaseBrowserClient()
          .from("dentists")
          .select("id, name, specialty, district, is_demo")
          .eq("is_active", true)
          .order("name");

        if (error) throw error;

        if (activo) {
          const habilitados = await Promise.all((data ?? []).map(async d => {
            if (d.is_demo) return d;
            const { data: valido, error: errorValidacion } = await getSupabaseBrowserClient()
              .rpc("contacto_odontologo_autorizado", { p_dentist_id: d.id, p_propietario: false });
            return !errorValidacion && valido ? d : null;
          }));
          if (!activo) return;
          const disponibles = habilitados.filter((d): d is Odontologo => d !== null);
          setOdontologos(disponibles);
          setOdontologoId(disponibles.some(d => d.id === odontologoInicial) ? odontologoInicial : "");
        }
      } catch {
        if (activo) {
          setErrorOdontologos("No se pudieron cargar los odontólogos.");
        }
      } finally {
        if (activo) setCargandoOdontologos(false);
      }
    }

    void cargarOdontologos();

    return () => {
      activo = false;
    };
  }, [odontologoInicial]);

  async function registrarSolicitud(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();

    if (guardando) return;

    setErrorRegistro("");
    setExitoRegistro("");

    if (cargandoSesion || !usuario) {
      setErrorRegistro("Debes iniciar sesión para registrar una solicitud.");
      return;
    }

    const seleccionado = odontologos.find(item => item.id === odontologoId);
    if (!seleccionado) {
      setErrorRegistro("Selecciona un odontólogo válido.");
      return;
    }

    const nombreLimpio = nombre.trim();
    const correoLimpio = correo.trim();
    const mensajeLimpio = mensaje.trim();

    const ahora = new Date();
    const hoy = [
      ahora.getFullYear(),
      String(ahora.getMonth() + 1).padStart(2, "0"),
      String(ahora.getDate()).padStart(2, "0"),
    ].join("-");

    const errorValidacion = validarSolicitud(
      {
        odontologoId,
        nombre: nombreLimpio,
        correo: correoLimpio,
        fecha,
        mensaje: mensajeLimpio,
      },
      hoy,
    );

    if (errorValidacion) {
      setErrorRegistro(errorValidacion);
      return;
    }

    setGuardando(true);

    try {
      const cliente = getSupabaseBrowserClient();

      const { data: identidad, error: errorIdentidad } =
        await cliente.auth.getUser();

      if (
        errorIdentidad ||
        !identidad.user ||
        identidad.user.id !== usuario.id
      ) {
        throw new Error("La sesión no es válida. Inicia sesión nuevamente.");
      }

      const academico = seleccionado.is_demo && academicos.has(seleccionado.id);
      if (academico && !cuentaAcademica) {
        setErrorRegistro("Este perfil es de demostración académica: solo admite citas de práctica desde cuentas de demostración.");
        return;
      }
      if ((!seleccionado.is_demo || academico) && adjuntos.items.length && !adjuntos.acepta) {
        setErrorRegistro("Acepta la autorización para adjuntar tus evaluaciones o desmárcalas.");
        return;
      }
      const { data: creada, error } = await cliente.from("appointment_requests").insert({
        dentist_id: odontologoId,
        contact_name: nombreLimpio,
        contact_email: correoLimpio,
        preferred_date: fecha,
        preferred_time: hora || null,
        message: mensajeLimpio,
        user_id: identidad.user.id,
        status: "requested",
        is_demo: seleccionado.is_demo,
      }).select("id").single();

      if (error) throw error;
      let adjuntosFallidos = false;
      if ((!seleccionado.is_demo || academico) && adjuntos.items.length && creada?.id) {
        // La cita ya quedó registrada; un fallo al adjuntar no la invalida.
        try { await compartirConCita(creada.id, adjuntos.items); } catch { adjuntosFallidos = true; }
      }

      setExitoRegistro(seleccionado.is_demo && !academico ? "Solicitud de demostración registrada. No corresponde a una cita real."
        : `${academico ? "Cita de práctica enviada al odontólogo ficticio. " : "Solicitud de cita enviada. "}Está pendiente de confirmación por el odontólogo.${adjuntos.items.length
          ? adjuntosFallidos ? " No pudimos adjuntar tus evaluaciones; puedes hacerlo desde Mis resultados." : ` Adjuntaste ${adjuntos.items.length} ${adjuntos.items.length === 1 ? "evaluación" : "evaluaciones"}.`
          : ""}`);
      setAdjuntos({ items: [], acepta: false });
      window.dispatchEvent(new Event("dentai:solicitud-registrada"));
      setOdontologoId("");
      setNombre("");
      setCorreo("");
      setFecha("");
      setHora("");
      setMensaje("");
    } catch (error) {
      setErrorRegistro(
        "No se pudo registrar la solicitud. Verifica tu sesión e inténtalo nuevamente.",
      );
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className={`${styles.tarjeta} ${styles.tarjetaFormulario}`}>
      <span className={styles.formularioIcono} aria-hidden="true"><Icono nombre="calendario" size={24} /></span>
      <h2 className={styles.tituloSeccion}>{esAcademico ? "Solicitar cita de práctica" : elegido?.is_demo === false ? "Solicitar cita odontológica" : "Nueva solicitud de cita"}</h2>

      <p className={styles.subtitulo}>
        Selecciona un profesional y una fecha preferida. En perfiles reales, la cita queda pendiente hasta que el odontólogo la confirme.
      </p>

      <ol className={styles.pasosSolicitud} aria-label="Cómo funciona una solicitud">
        <li><span>1</span>Elige un profesional</li>
        <li><span>2</span>Propón fecha y hora</li>
        <li><span>3</span>Espera su respuesta</li>
      </ol>

      <form className={styles.formulario} onSubmit={registrarSolicitud}>
        <div className={styles.grid}>
          <div className={`${styles.campo} ${styles.campoCompleto}`}>
            <label className={styles.etiqueta} htmlFor="odontologo">
              Odontólogo *
            </label>

            <select
              id="odontologo"
              className={styles.select}
              required
              value={odontologoId}
              onChange={(e) => setOdontologoId(e.target.value)}
              disabled={cargandoOdontologos || Boolean(errorOdontologos)}
            >
              <option value="">
                {cargandoOdontologos
                  ? "Cargando odontólogos..."
                  : "Selecciona un odontólogo"}
              </option>

              {odontologos.map((odontologo) => (
                <option key={odontologo.id} value={odontologo.id}>
                  {odontologo.name} — {odontologo.specialty} {academicos.has(odontologo.id) ? "(demostración académica)" : odontologo.is_demo ? "(demostración)" : "(atención real)"}
                  {" · "}
                  {odontologo.district}
                </option>
              ))}
            </select>

            {errorOdontologos && (
              <p className={styles.error} role="alert">
                {errorOdontologos}
              </p>
            )}
          </div>

          <div className={styles.campo}>
            <label className={styles.etiqueta} htmlFor="nombre">
              Nombre completo *
            </label>
            <input
              id="nombre"
              className={styles.input}
              required
              autoComplete="name"
              placeholder="Ingresa tu nombre completo"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </div>

          <div className={styles.campo}>
            <label className={styles.etiqueta} htmlFor="correo">
              Correo electrónico *
            </label>
            <input
              id="correo"
              className={styles.input}
              type="email"
              required
              autoComplete="email"
              placeholder="ejemplo@correo.com"
              value={correo}
              onChange={(e) => setCorreo(e.target.value)}
            />
          </div>

          <div className={styles.campo}>
            <label className={styles.etiqueta} htmlFor="fecha">
              Fecha preferida *
            </label>
            <input
              id="fecha"
              className={styles.input}
              type="date"
              required
              min={fechaMinima || undefined}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
            />
          </div>

          <div className={styles.campo}>
            <label className={styles.etiqueta} htmlFor="hora">
              Hora preferida (opcional)
            </label>
            <input
              id="hora"
              className={styles.input}
              type="time"
              value={hora}
              onChange={(e) => setHora(e.target.value)}
            />
          </div>

          <div className={`${styles.campo} ${styles.campoCompleto}`}>
            <label className={styles.etiqueta} htmlFor="mensaje">
              Mensaje adicional (opcional)
            </label>
            <textarea
              id="mensaje"
              className={styles.textarea}
              maxLength={1000}
              placeholder="Escribe algún detalle sobre tu solicitud..."
              value={mensaje}
              onChange={(e) => setMensaje(e.target.value)}
            />
            <small className={styles.contador}>
              {mensaje.length}/1000 caracteres
            </small>
          </div>
        </div>

        {usuario && admiteCita && (!esAcademico || cuentaAcademica) && <AdjuntarEvaluaciones valor={adjuntos} onChange={setAdjuntos} />}

        <div className={styles.aviso}>
          {esAcademico
            ? cuentaAcademica
              ? "Cita de práctica con un profesional y una clínica ficticios. Recorre confirmación, evaluaciones compartidas y atención, sin valor clínico."
              : "Este perfil es de demostración académica y solo atiende citas de práctica de cuentas de demostración."
            : elegido?.is_demo === false
            ? "La solicitud será revisada por el odontólogo. No se considera confirmada hasta que cambie a estado Confirmada. No incluyas datos clínicos sensibles."
            : "Los perfiles de demostración no representan consultas ni citas reales."}
        </div>

        {errorSesion && (
          <p className={styles.error} role="alert">
            {errorSesion}
          </p>
        )}

        {errorRegistro && (
          <p className={styles.error} role="alert">
            {errorRegistro}
          </p>
        )}

        {exitoRegistro && (
          <p className={styles.exito} role="status">
            {exitoRegistro}
          </p>
        )}

        <button
          className={styles.boton}
          type="submit"
          disabled={
            guardando ||
            cargandoSesion ||
            !usuario ||
            cargandoOdontologos ||
            Boolean(errorOdontologos)
          }
        >
          {guardando ? "Registrando..." : "Registrar solicitud"}
        </button>

        {!cargandoSesion && !usuario && (
          <p className={styles.aviso}>
            <Link href={odontologoId ? `/cuenta?continuar=${encodeURIComponent(enlaceSolicitud(odontologoId))}` : "/cuenta"}>Inicia sesión en Mi cuenta</Link> para registrar tu solicitud y consultar su estado.
          </p>
        )}
      </form>
    </section>
  );
}

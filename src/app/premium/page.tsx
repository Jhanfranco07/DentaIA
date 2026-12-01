"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { PLAN_PREMIUM_MENSUAL } from "@/lib/stripe/plan";
import styles from "./premium.module.css";
import Tarjeta3D from "@/components/Tarjeta3D";
import { Icono } from "@/components/Identidad";
import PortalShell from "@/components/PortalShell";
import PublicShell from "@/components/PublicShell";
import { NAVEGACION_PACIENTE } from "@/components/navegacion-portal";
import { useSesion } from "@/features/cuenta/useSesion";
import { rolesDelUsuario } from "@/features/autorizacion/roles";

type Estado = {
  plan: "basic" | "premium";
  subscription: { status: string; current_period_end: string | null; cancel_at_period_end: boolean } | null;
};

const ESTADOS_EXISTENTES = ["active", "trialing", "past_due", "unpaid", "incomplete"];

export default function PremiumPage() {
  const { usuario, cargando: comprobandoSesion, errorSesion, verificar } = useSesion();
  const paciente = rolesDelUsuario(usuario).includes("paciente");
  const [estado, setEstado] = useState<Estado | null>(null);
  const [correo, setCorreo] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [iniciar, setIniciar] = useState(false);
  const inicioEjecutado = useRef(false);

  const token = useCallback(async () => {
    const { data, error: authError } = await getSupabaseBrowserClient().auth.getSession();
    if (authError || !data.session) throw new Error("Inicia sesión para continuar.");
    return data.session.access_token;
  }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      const { data, error: authError } = await getSupabaseBrowserClient().auth.getSession();
      if (authError) throw authError;
      if (!data.session) {
        setCorreo(null);
        setEstado(null);
        return;
      }
      setCorreo(data.session.user.email ?? "Cuenta de DentaIA");
      const res = await fetch("/api/premium/status", {
        headers: { Authorization: "Bearer " + data.session.access_token },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error("No pudimos consultar tu plan. Inténtalo de nuevo.");
      const plan: Estado = await res.json();
      setEstado(plan);
    } catch (cause) {
      setEstado(null);
      setError(cause instanceof Error ? cause.message : "No se pudo consultar tu plan.");
    } finally {
      setCargando(false);
    }
  }, []);

  const contratar = useCallback(async () => {
    setProcesando(true);
    setError("");
    setMensaje("");
    try {
      const accessToken = await token();
      const res = await fetch("/api/stripe/subscription/checkout", {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken },
        signal: AbortSignal.timeout(15000),
      });
      const json: { error?: string; url?: string } = await res.json();
      if (!res.ok) throw new Error(json.error ?? "No pudimos abrir Stripe Checkout.");
      if (!json.url) throw new Error("Stripe no devolvió una URL.");
      const url = new URL(json.url);
      if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com") throw new Error("URL de Stripe no válida.");
      window.location.assign(url.href);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos abrir Stripe Checkout.");
      setProcesando(false);
    }
  }, [token]);

  useEffect(() => {
    const solicitado = new URLSearchParams(window.location.search).get("iniciar") === "1";
    setIniciar(solicitado);
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (!iniciar || cargando || inicioEjecutado.current) return;
    // No duplicar una suscripción ni saltar la verificación del estado.
    if (correo && !estado) return;
    inicioEjecutado.current = true;
    if (!correo) {
      window.location.replace("/cuenta?continuar=%2Fpremium%3Finiciar%3D1");
      return;
    }
    if (estado && !ESTADOS_EXISTENTES.includes(estado.subscription?.status ?? "") && estado.plan !== "premium") {
      void contratar();
    }
  }, [iniciar, cargando, correo, estado, contratar]);

  async function cancelar() {
    setProcesando(true);
    setError("");
    setMensaje("");
    try {
      const accessToken = await token();
      const res = await fetch("/api/stripe/subscription/cancel", {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken },
        signal: AbortSignal.timeout(15000),
      });
      const json: { error?: string } = await res.json();
      if (!res.ok) throw new Error(json.error ?? "No se pudo cancelar.");
      setMensaje("La cancelación quedó solicitada. Mantendrás el acceso hasta el final del período.");
      await cargar();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo cancelar.");
    } finally {
      setProcesando(false);
    }
  }

  const suscripcion = estado?.subscription;
  const vigente = estado?.plan === "premium";
  const existente = Boolean(suscripcion && ESTADOS_EXISTENTES.includes(suscripcion.status));
  const fecha = suscripcion?.current_period_end && !Number.isNaN(Date.parse(suscripcion.current_period_end))
    ? new Date(suscripcion.current_period_end).toLocaleDateString("es-PE") : null;
  const precio = (PLAN_PREMIUM_MENSUAL.amount / 100).toFixed(2);

  const etapa = !correo ? 1 : vigente ? 3 : 2;
  const contenido = (
    <div className={styles.pagina}>
      <section className={styles.hero} aria-labelledby="premium-titulo">
        <div className={styles.heroTexto}>
          <span className={styles.eyebrow}><Icono nombre="destello" size={15} /> DentaIA Premium · experiencia de prueba</span>
          <h1 id="premium-titulo">Más posibilidades para tu sonrisa.</h1>
          <p>Conoce tu plan, consulta el estado de tu cuenta y continúa de forma segura a Stripe Sandbox para activar el análisis multimodelo y tu Historial Premium.</p>
          <div className={styles.precio}>
            <strong>S/ {precio}</strong>
            <span><b>por mes · importe simulado</b>Sin cargos reales en Stripe Sandbox</span>
          </div>
        </div>
        <Tarjeta3D className={styles.membresia}>
          <span className={styles.membresiaCabecera}><span className={styles.membresiaLogo}><Icono nombre="diente" size={20} /></span>DentaIA<em>{vigente ? "Premium activo" : cargando ? "Verificando" : correo ? "Plan Basic" : "Sin sesión"}</em></span>
          <span className={styles.membresiaChip} />
          <span className={styles.membresiaPlan}>Premium mensual</span>
          <span className={styles.membresiaPie}><span>{correo ?? "Tu cuenta DentaIA"}</span><strong>S/ {precio}</strong></span>
          <span className={styles.membresiaDiente}><Icono nombre="diente" size={150} /></span>
        </Tarjeta3D>
      </section>

      <div className={styles.estadoCuenta} role="status">
        <span className={styles.estadoAvatar} aria-hidden="true"><Icono nombre="persona" size={20} /></span>
        <div><strong>{cargando ? "Comprobando tu cuenta…" : correo ? "Tu cuenta DentaIA" : "Aún no has iniciado sesión"}</strong>
          <span>{correo ?? "Puedes ingresar con una cuenta existente o registrarte."}</span></div>
        <span className={styles.etiqueta} data-activo={vigente || undefined}>{cargando ? "Verificando" : vigente ? "Premium activo" : correo ? "Plan Basic" : "Sin sesión"}</span>
      </div>

      <div className={styles.columnas}>
        <section className={styles.panel} aria-labelledby="plan-titulo">
          <h2 id="plan-titulo">{vigente ? "Tu suscripción Premium" : "Completa tu experiencia Premium"}</h2>
          <ol className={styles.recorrido} aria-label="Pasos para activar Premium">
            {["Tu cuenta", "Pago de prueba en Stripe", "Confirmación del plan"].map((paso, i) => <li key={paso} data-estado={i + 1 < etapa || (etapa === 3 && i === 2) ? "hecho" : i + 1 === etapa ? "actual" : undefined} aria-current={i + 1 === etapa ? "step" : undefined}>
              <span>{i + 1 < etapa || (etapa === 3 && i === 2) ? <Icono nombre="check" size={15} /> : i + 1}</span>{paso}
            </li>)}
          </ol>
          {vigente ? (
            <p className={styles.destacado}>¡Tu plan Premium está activo!</p>
          ) : <p>Tu elección está lista. Si ya tienes cuenta, no necesitas registrarte nuevamente. La activación se confirmará únicamente mediante el webhook firmado de Stripe.</p>}
          {existente && <p className={styles.nota}>Suscripción registrada: <strong>{suscripcion?.status}</strong>. {fecha ? "Vigencia hasta " + fecha + "." : ""} No generaremos otra suscripción mientras esta siga en curso.</p>}
          {suscripcion?.cancel_at_period_end && <p className={styles.nota}>Tu suscripción está programada para finalizar al término del período.</p>}
          {cargando && <p role="status">Consultando el estado de la suscripción…</p>}
          <div className={styles.acciones}>
            {!cargando && !correo && (
              <>
                <Link className={styles.primario} href="/cuenta?continuar=%2Fpremium%3Finiciar%3D1">Ya tengo cuenta · Iniciar sesión</Link>
                <Link className={styles.secundario} href={"/cuenta?modo=registro&continuar=%2Fpremium%3Finiciar%3D1"}>Crear cuenta</Link>
              </>
            )}
            {!cargando && correo && estado && !existente && !vigente && (
              <button className={styles.primario} type="button" disabled={procesando} onClick={() => void contratar()}>
                {procesando ? "Conectando con Stripe…" : "Continuar a Stripe Sandbox"}
              </button>
            )}
            {!cargando && existente && !suscripcion?.cancel_at_period_end && ["active", "trialing", "past_due"].includes(suscripcion?.status ?? "") && (
              <button className={styles.secundario} type="button" disabled={procesando} onClick={() => void cancelar()}>Cancelar al final del período</button>
            )}
            {correo && <button className={styles.secundario} type="button" disabled={procesando || cargando} onClick={() => void cargar()}>Actualizar estado</button>}
            {!cargando && correo && !estado && <button className={styles.secundario} type="button" onClick={() => void cargar()}>Reintentar consulta</button>}
          </div>
          {mensaje && <p role="status" className={styles.ok}>{mensaje}</p>}
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <div className={styles.prueba}>
            <div className={styles.tarjetaPrueba} aria-hidden="true">
              <span className={styles.tarjetaPruebaChip} />
              <span className={styles.tarjetaPruebaNumero}>4242 4242 4242 4242</span>
              <span className={styles.tarjetaPruebaPie}><span>Tarjeta de prueba</span><span>12/34 · 123</span></span>
            </div>
            <p><Icono nombre="privacidad" size={16} /> <span>Pago exclusivamente de prueba. Utiliza la tarjeta de Stripe <strong>4242 4242 4242 4242</strong>, una fecha futura y un CVC de prueba. Nunca ingreses una tarjeta real aquí.</span></p>
          </div>
        </section>

        <aside className={styles.lateral} aria-labelledby="beneficios-titulo">
          <h2 id="beneficios-titulo">¿Qué incluye?</h2>
          <p>Todo lo que obtienes con cada plan.</p>
          <div className={styles.planes}>
            <div className={styles.plan} data-actual={!vigente || undefined}>
              <span className={styles.planNombre}>Basic {!vigente && correo && <small>Tu plan</small>}</span>
              <ul>
                {["Análisis orientativo de tu sonrisa", "Rutinas y avisos de Denti", "Solicitudes a odontólogos", "Guías de buenas prácticas"].map(t => <li key={t}><Icono nombre="check" size={14} />{t}</li>)}
              </ul>
            </div>
            <div className={`${styles.plan} ${styles.planPremium}`} data-actual={vigente || undefined}>
              <span className={styles.planNombre}><Icono nombre="destello" size={15} /> Premium {vigente && <small>Tu plan</small>}</span>
              <ul>
                <li><Icono nombre="check" size={14} />Funciones de la experiencia Gratis.</li>
                <li><Icono nombre="check" size={14} />Plan y suscripción consultables desde tu cuenta.</li>
                <li><Icono nombre="check" size={14} />Análisis multimodelo de piezas y posibles hallazgos.</li>
                <li><Icono nombre="check" size={14} />Historial Premium con seguimiento en el tiempo.</li>
                <li><Icono nombre="check" size={14} />Resultados compartibles con tu odontólogo.</li>
              </ul>
            </div>
          </div>
          <div className={styles.ayuda}>El pago de demostración no equivale a una atención clínica. <Link href="/panel">Volver al panel</Link></div>
        </aside>
      </div>
    </div>
  );

  // Mientras Supabase valida la sesión, no renderizar la navegación pública.
  // De otro modo aparece por un instante el acceso al cambiar desde el portal.
  if (comprobandoSesion || errorSesion) return <main id="contenido" tabIndex={-1} className={`${styles.pagina} ${styles.verificacionSesion}`}>
    {errorSesion ? <div><p role="alert">No pudimos validar tu sesión: {errorSesion}</p>
      <button type="button" onClick={() => { void verificar(); }}>Volver a comprobar</button></div>
      : <p role="status" aria-live="polite">Comprobando tu sesión…</p>}
  </main>;

  // La suscripción es una sección del portal, no un destino aislado sin navegación.
  if (paciente) return <PortalShell area="Paciente" descripcion="Tu espacio personal" enlaces={NAVEGACION_PACIENTE} mostrarCuentaHeader={false}>{contenido}</PortalShell>;
  return <PublicShell>{contenido}</PublicShell>;
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import styles from "./administracion.module.css";

type Profesional = {
  userId: string; email: string | null; nombre: string; estadoCuenta: string | null; cuentaConfirmada: boolean;
  professionalId: string | null; estadoProfesional: string | null;
  perfil: { nombre: string; especialidad: string; distrito: string; esDemo: boolean; activo: boolean } | null;
  credenciales: { decision: string; referencia: string; motivo: string; fecha: string; revisor: string | null }[];
  membresias: { membershipId: string; clinica: string; estado: string; desde: string; hasta: string | null; vigente: boolean }[];
};
type Listado = { profesionales: Profesional[]; perfilesDemo: number; clinicas: { id: string; nombre: string }[];
  auditoria: { requestId: string; operacion: string; actor: string | null; resultado: string; fecha: string }[] };
const VACIO: Listado = { profesionales: [], perfilesDemo: 0, clinicas: [], auditoria: [] };
type PerfilAcademico = { professionalId: string; dentistId: string; nombre: string; activo: boolean; cuentaAcademica: boolean; elegible: boolean; habilitado: boolean };
type Academico = { perfiles: PerfilAcademico[]; auditoria: Listado["auditoria"] };
const ACADEMICO_VACIO: Academico = { perfiles: [], auditoria: [] };
const MOTIVO_ACADEMICO: Record<string, string> = {
  CUENTA_NO_ACADEMICA: "La cuenta no pertenece al lote de demostración académica.",
  DEMO_NO_ELEGIBLE: "Falta verificación vigente o membresía clínica activa.",
  PERFIL_NO_ES_DEMO: "Solo se habilitan perfiles de demostración.",
};
const fecha = (value: string) => new Date(value).toLocaleString("es-PE", { timeZone: "America/Lima" });

export default function GestorProfesionales() {
  const [listado, setListado] = useState<Listado>(VACIO);
  const [academico, setAcademico] = useState<Academico>(ACADEMICO_VACIO);
  const [cargando, setCargando] = useState(true), [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(""), [mensaje, setMensaje] = useState("");
  const [busqueda, setBusqueda] = useState(""), [filtro, setFiltro] = useState("");
  const [usuario, setUsuario] = useState(""), [clinica, setClinica] = useState("");
  const [referencia, setReferencia] = useState(""), [motivo, setMotivo] = useState("");
  const solicitud = useRef<{ body: string; id: string } | null>(null);
  const bloqueo = useRef(false);

  const cargar = useCallback(async (signal?: AbortSignal) => {
    setCargando(true); setError("");
    try {
      const { data } = await getSupabaseBrowserClient().auth.getSession();
      if (!data.session) throw new Error();
      const response = await fetch("/api/administracion/profesionales", { cache: "no-store", signal,
        headers: { Authorization: `Bearer ${data.session.access_token}` } });
      const result = await response.json();
      if (!response.ok || result.ok !== true || !Array.isArray(result.profesionales)
        || !Array.isArray(result.clinicas) || !Array.isArray(result.auditoria)) throw new Error();
      if (!signal?.aborted) setListado(result);
      // La modalidad académica es un listado aparte: si no está disponible, la gestión real sigue funcionando.
      const demo = await fetch("/api/administracion/profesionales/demo-academico", { cache: "no-store", signal,
        headers: { Authorization: `Bearer ${data.session.access_token}` } }).then(r => r.json()).catch(() => null);
      if (!signal?.aborted) setAcademico(demo?.ok === true && Array.isArray(demo.perfiles) && Array.isArray(demo.auditoria) ? demo : ACADEMICO_VACIO);
    } catch {
      if (!signal?.aborted) { setListado(VACIO); setError("No se pudo consultar el servicio. Comprueba tu sesión y MFA reciente."); }
    } finally { if (!signal?.aborted) setCargando(false); }
  }, []);
  useEffect(() => { const controller = new AbortController(); void cargar(controller.signal); return () => controller.abort(); }, [cargar]);

  const seleccionado = listado.profesionales.find(p => p.userId === usuario);
  const visibles = listado.profesionales.filter(p => `${p.nombre} ${p.email ?? ""}`.toLocaleLowerCase("es").includes(busqueda.toLocaleLowerCase("es"))
    && (!filtro || (filtro === "sin-registro" ? !p.professionalId : filtro === "demo" ? p.perfil?.esDemo : p.estadoProfesional === filtro)));

  const academicoSeleccionado = academico.perfiles.find(p => p.professionalId === seleccionado?.professionalId);

  async function ejecutar(operacion: string, args: Record<string, string>, ruta = "/api/administracion/profesionales") {
    if (bloqueo.current) return;
    bloqueo.current = true; setOcupado(true); setError(""); setMensaje("");
    const body = JSON.stringify({ operacion, ...args });
    if (solicitud.current?.body !== body) solicitud.current = { body, id: crypto.randomUUID() };
    try {
      const { data } = await getSupabaseBrowserClient().auth.getSession();
      if (!data.session) throw new Error();
      const response = await fetch(ruta, { method: "POST", cache: "no-store",
        headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json", "Idempotency-Key": solicitud.current.id }, body });
      const result = await response.json();
      if (!response.ok || result.ok !== true) {
        setError(result.codigo === "ESCRITURAS_DESACTIVADAS" ? "Las escrituras administrativas están desactivadas."
          : MOTIVO_ACADEMICO[String(result.codigo)] ? `Operación rechazada: ${MOTIVO_ACADEMICO[String(result.codigo)]}`
          : `Operación rechazada (${String(result.codigo ?? "NO_CONFIRMADA")}). Revisa la elegibilidad y tu MFA reciente.`);
        return;
      }
      solicitud.current = null;
      setMensaje("Operación confirmada y auditada."); await cargar();
    } catch { setError("No se confirmó la operación. Actualiza el listado antes de repetir; el reintento conserva la misma solicitud."); }
    finally { bloqueo.current = false; setOcupado(false); }
  }

  return <section className={styles.bloque} aria-labelledby="profesionales-titulo">
    <div className={styles.tituloBloque}><h2 id="profesionales-titulo">Gestión profesional</h2><span className={styles.indicador}>MFA reciente · Auditoría</span></div>
    <p>Registro → revisión documental → activación con membresía clínica. Las credenciales deben corresponder a la identidad real. Los perfiles de demostración se mantienen identificados ({listado.perfilesDemo}).</p>
    <button type="button" className={styles.accionEstado} disabled={cargando || ocupado} onClick={() => void cargar()}>Actualizar profesionales</button>
    {error && <p role="alert" className={styles.errorAdmin}>{error}</p>}
    {mensaje && <p role="status" className={styles.propuesta}>{mensaje}</p>}
    {cargando ? <p role="status">Consultando profesionales…</p> : <>
      <div className={styles.filtrosAdmin}>
        <label>Buscar nombre o correo<input value={busqueda} onChange={e => setBusqueda(e.target.value)} /></label>
        <label>Estado profesional<select value={filtro} onChange={e => setFiltro(e.target.value)}>
          <option value="">Todos</option><option value="sin-registro">Sin registro</option><option value="pending">Pendiente</option>
          <option value="verified">Verificado</option><option value="suspended">Suspendido</option><option value="demo">Demostración</option>
        </select></label>
        <label>Profesional<select value={usuario} disabled={ocupado} onChange={e => { setUsuario(e.target.value); setReferencia(""); setMotivo(""); }}>
          <option value="">Selecciona una cuenta</option>{visibles.map(p => <option key={p.userId} value={p.userId}>{p.nombre} · {p.email} · {p.estadoProfesional ?? "Sin registro"}</option>)}
        </select></label>
      </div>
      {!visibles.length && <p role="status">No hay profesionales que coincidan.</p>}
      {seleccionado && <div>
        <h3>{seleccionado.nombre}</h3><p>{seleccionado.email} · Cuenta: {seleccionado.estadoCuenta ?? "No habilitada"} · Correo {seleccionado.cuentaConfirmada ? "confirmado" : "sin confirmar"}</p>
        <p>{seleccionado.perfil ? `${seleccionado.perfil.esDemo ? "Demostración" : "Perfil real"} · ${seleccionado.estadoProfesional} · ${seleccionado.perfil.activo ? "Publicación habilitada (sujeta a elegibilidad vigente)" : "No publicado"}` : "Perfil pendiente de registro"}</p>
        {!seleccionado.professionalId ? <form key={seleccionado.userId} className={styles.formularioAdmin} onSubmit={event => {
          event.preventDefault(); const data = new FormData(event.currentTarget);
          void ejecutar("registrar", { userId: seleccionado.userId, nombre: String(data.get("nombre")), especialidad: String(data.get("especialidad")), distrito: String(data.get("distrito")) });
        }}>
          <label>Nombre profesional<input name="nombre" required minLength={3} maxLength={120} defaultValue={seleccionado.nombre} /></label>
          <label>Especialidad<input name="especialidad" required minLength={3} maxLength={80} /></label>
          <label>Distrito<input name="distrito" required minLength={2} maxLength={80} /></label>
          <button className={styles.accionEstado} disabled={ocupado}>Registrar perfil pendiente</button>
        </form> : <>
          {!seleccionado.perfil?.esDemo && <form className={styles.formularioAdmin} onSubmit={event => {
            event.preventDefault(); const decision = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
            if (decision === "approved" || decision === "rejected") void ejecutar("verificar", { professionalId: seleccionado.professionalId!, decision, referencia, motivo });
          }}>
            <label>Referencia documental<input required minLength={3} maxLength={300} value={referencia} onChange={e => setReferencia(e.target.value)} /></label>
            <label>Motivo de la decisión<input required minLength={3} maxLength={1000} value={motivo} onChange={e => setMotivo(e.target.value)} /></label>
            <button name="decision" value="approved" className={styles.accionEstado} disabled={ocupado}>Aprobar verificación</button>
            <button name="decision" value="rejected" className={styles.accionEstado} disabled={ocupado}>Rechazar verificación</button>
          </form>}
          {seleccionado.perfil?.esDemo && <section className={styles.academico} aria-labelledby="academico-titulo">
            <h4 id="academico-titulo">Modalidad académica</h4>
            <p>Perfil y clínica ficticios para la exposición. Al habilitarlo aparece en el directorio de demostración, identificado como ficticio,
              y solo atiende citas de pacientes de demostración. Sigue siendo un perfil de demostración: no se convierte en real ni adquiere credenciales clínicas.</p>
            <p role="status">{!academicoSeleccionado ? "Estado académico no disponible."
              : academicoSeleccionado.habilitado ? "Habilitado en el directorio de demostración."
              : !academicoSeleccionado.cuentaAcademica ? MOTIVO_ACADEMICO.CUENTA_NO_ACADEMICA
              : !academicoSeleccionado.elegible ? MOTIVO_ACADEMICO.DEMO_NO_ELEGIBLE : "Listo para habilitar."}</p>
            <button type="button" className={styles.accionEstado}
              disabled={ocupado || !academicoSeleccionado || academicoSeleccionado.habilitado || !academicoSeleccionado.elegible}
              onClick={() => void ejecutar("habilitar", { professionalId: seleccionado.professionalId! }, "/api/administracion/profesionales/demo-academico")}>Habilitar para demostración académica</button>
            <button type="button" className={styles.accionEstado} disabled={ocupado || !academicoSeleccionado?.activo}
              onClick={() => void ejecutar("desactivar", { professionalId: seleccionado.professionalId! }, "/api/administracion/profesionales/demo-academico")}>Desactivar y revocar accesos</button>
          </section>}
          {!seleccionado.perfil?.esDemo && <div className={styles.formularioAdmin}>
            <label>Clínica para la activación<select value={clinica} disabled={ocupado} onChange={e => setClinica(e.target.value)}>
              <option value="">Selecciona una clínica</option>{listado.clinicas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select></label>
            <button type="button" className={styles.accionEstado} disabled={ocupado || seleccionado.estadoProfesional !== "verified" || seleccionado.perfil?.esDemo === true || (!clinica && !seleccionado.membresias.some(m => m.vigente))}
              onClick={() => void ejecutar("habilitar", { professionalId: seleccionado.professionalId!, ...(clinica ? { clinicId: clinica } : {}) })}>Activar perfil y vincular si corresponde</button>
            <button type="button" className={styles.accionEstado} disabled={ocupado || seleccionado.perfil?.esDemo === true || !seleccionado.perfil?.activo}
              onClick={() => void ejecutar("desactivar", { professionalId: seleccionado.professionalId! })}>Desactivar perfil público</button>
          </div>}
          <h4>Membresías clínicas</h4>{!seleccionado.membresias.length && <p>Sin membresías. La primera se crea junto con la activación.</p>}
          <ul>{seleccionado.membresias.map(m => <li key={m.membershipId}>{m.clinica} · {m.vigente ? "Vigente" : "No vigente"} · Desde {fecha(m.desde)} · {m.hasta ? `Hasta ${fecha(m.hasta)}` : "Sin fecha de término"}</li>)}</ul>
          <p>Las vinculaciones adicionales y revocaciones se gestionan en «Odontólogos y clínicas»; las sedes, en «Consultorios».</p>
          <h4>Revisiones documentales</h4><ul>{seleccionado.credenciales.map((c, i) => <li key={`${c.fecha}-${i}`}>{c.decision} · {c.referencia} · {c.motivo} · {c.revisor} · {fecha(c.fecha)}</li>)}</ul>
        </>}
      </div>}
      <details><summary>Trazabilidad administrativa (últimas 100 operaciones)</summary><ul>{[...listado.auditoria, ...academico.auditoria]
        .sort((a, b) => b.fecha.localeCompare(a.fecha)).map(a => <li key={a.requestId}>{fecha(a.fecha)} · {a.operacion} · {a.actor} · {a.resultado} · Solicitud {a.requestId}</li>)}</ul></details>
    </>}
  </section>;
}

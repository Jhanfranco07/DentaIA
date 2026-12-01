"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { usePlanPaciente } from "@/features/planes/usePlanPaciente";
import ResultadosVisuales from "./ResultadosVisuales";
import { fallbackExplanation } from "./explicacion-plantilla";
import { regionConAmarillo } from "./explicacion-color";
import { SMILE_STORAGE_CONSENT_VERSION, type EvaluacionGuardada } from "./smile-persistence";
import styles from "@/features/premium-vision/premium-history.module.css";

type Historial = { consent: { id: string; acceptedAt: string } | null; analyses: EvaluacionGuardada[] };
type Vista = { kind: "cargando" | "denegado" | "error" } | { kind: "listo"; historial: Historial };
type Concesion = { id: string; expiresAt: string; estado: string };

const BUCKET = "smile-analysis-private";
const fechas = new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" });
const ESTADOS: Record<EvaluacionGuardada["result"]["status"], string> = {
  evaluable: "Evaluable", partially_evaluable: "Parcialmente evaluable", not_evaluable: "No evaluable",
};

class ErrorPrivado extends Error { constructor(readonly status: number) { super("PRIVATE_REQUEST_FAILED"); } }

async function peticion(url: string, init?: RequestInit) {
  const sesion = await getSupabaseBrowserClient().auth.getSession();
  if (sesion.error || !sesion.data.session) throw new ErrorPrivado(401);
  const respuesta = await fetch(url, {
    ...init, cache: "no-store", credentials: "same-origin",
    headers: { Authorization: "Bearer " + sesion.data.session.access_token, ...init?.headers },
  });
  if (!respuesta.ok) throw new ErrorPrivado(respuesta.status);
  return respuesta;
}

/** Evaluaciones Smile V17 guardadas: se leen de Supabase; nunca se vuelve a ejecutar el modelo. */
export default function HistorialSmile() {
  const [vista, setVista] = useState<Vista>({ kind: "cargando" });
  const [revision, setRevision] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  const refrescar = useCallback(() => setRevision(valor => valor + 1), []);

  useEffect(() => {
    let vivo = true;
    peticion("/api/patient/smile-history")
      .then(async respuesta => { const historial: Historial = await respuesta.json(); if (vivo) setVista({ kind: "listo", historial }); })
      .catch(error => { if (vivo) setVista({ kind: error instanceof ErrorPrivado && [401, 403].includes(error.status) ? "denegado" : "error" }); });
    return () => { vivo = false; };
  }, [revision]);

  const comando = useCallback(async (cuerpo: Record<string, unknown>, exito: string) => {
    setOcupado(true); setAviso("");
    try {
      await peticion("/api/patient/smile-history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
      setAviso(exito);
      refrescar();
    } catch {
      setAviso("No pudimos completar la acción. Inténtalo de nuevo.");
    } finally {
      setOcupado(false);
    }
  }, [refrescar]);

  return <section className={styles.surface} aria-labelledby="historial-smile-titulo">
    <h2 id="historial-smile-titulo">Evaluaciones de tonalidad guardadas</h2>
    {vista.kind !== "listo" ? <>
      <p role="status">{vista.kind === "cargando" ? "Cargando evaluaciones…" : vista.kind === "denegado"
        ? "Esta sesión no tiene acceso a tus evaluaciones." : "Tus evaluaciones no están disponibles en este momento."}</p>
      {vista.kind !== "cargando" && <button type="button" className={styles.button} onClick={refrescar}>Volver a consultar</button>}
    </> : <Contenido historial={vista.historial} ocupado={ocupado} aviso={aviso} comando={comando} />}
  </section>;
}

function Contenido({ historial, ocupado, aviso, comando }: {
  historial: Historial; ocupado: boolean; aviso: string;
  comando: (cuerpo: Record<string, unknown>, exito: string) => Promise<void>;
}) {
  return <>
    <p>Resultados orientativos de Smile V17 guardados con tu autorización. No son diagnósticos; consulta a un odontólogo para una evaluación clínica.</p>
    {aviso && <p role="status">{aviso}</p>}
    {!historial.analyses.length && <p>Aún no tienes evaluaciones guardadas. Marca <strong>Guardar en Mis resultados</strong> al analizar una fotografía en <Link href="/analisis">Análisis</Link>.</p>}
    <ul className={styles.evaluations}>
      {historial.analyses.map(item => <li key={item.id}>
        <details>
          <summary>{fechas.format(new Date(item.analyzedAt))} · {ESTADOS[item.result.status]} · {item.result.regions.filter(regionConAmarillo).length} con amarillo destacado</summary>
          <Detalle item={item} />
          <Permisos item={item} ocupado={ocupado} comando={comando} />
        </details>
      </li>)}
    </ul>
    <section className={styles.permissions}>
      <h3>Autorización de guardado</h3>
      <div className={styles.consent}>
        <span>Guardar fotografías y resultados de tonalidad · {historial.consent ? "Autorizado" : "Sin autorización"}</span>
        <button type="button" className={styles.button} disabled={ocupado} onClick={() => void comando(historial.consent
          ? { action: "consent_revoke" }
          : { action: "consent_accept", version: SMILE_STORAGE_CONSENT_VERSION, accepted: true },
        historial.consent ? "Autorización retirada. Las nuevas evaluaciones no se guardarán." : "Autorización registrada.")}>
          {historial.consent ? "Retirar autorización" : "Autorizar"}
        </button>
      </div>
      <p>Retirar la autorización detiene el guardado y el acceso de tu odontólogo a estas evaluaciones. Tú conservas el acceso y puedes eliminarlas.</p>
    </section>
  </>;
}

function Detalle({ item }: { item: EvaluacionGuardada }) {
  const router = useRouter();
  const plan = usePlanPaciente();
  const [imagenes, setImagenes] = useState<{ original: string; overlay: string } | null>(null);
  const [errorImagen, setErrorImagen] = useState(false);

  useEffect(() => {
    let vivo = true;
    const urls: string[] = [];
    const bucket = getSupabaseBrowserClient().storage.from(BUCKET);
    const descargar = async (ruta: string | null) => {
      if (!ruta) return "";
      const { data, error } = await bucket.download(ruta);
      if (error || !data) throw error ?? new Error("download");
      const url = URL.createObjectURL(data);
      urls.push(url);
      return url;
    };
    Promise.all([descargar(item.originalPath), descargar(item.overlayPath).catch(() => "")])
      .then(([original, overlay]) => { if (vivo) setImagenes({ original, overlay }); })
      .catch(() => { if (vivo) setErrorImagen(true); });
    return () => { vivo = false; urls.forEach(url => URL.revokeObjectURL(url)); };
  }, [item.originalPath, item.overlayPath]);

  return <div className={styles.detail}>
    <p>Motor {item.engineVersion}. Resultado guardado; no se volvió a analizar la fotografía.</p>
    {errorImagen && <p role="status">No pudimos cargar la fotografía privada. El resultado técnico sigue disponible.</p>}
    {(imagenes || errorImagen) && <ResultadosVisuales result={item.result} image={imagenes?.original ?? ""} smileOverlay={imagenes?.overlay ?? ""}
      explanation={fallbackExplanation(item.result)} explaining={false} plan={plan} onNewPhoto={() => router.push("/analisis")} />}
    {!imagenes && !errorImagen && <p role="status">Cargando fotografía privada…</p>}
    {!!item.result.limitations.length && <><h3>Limitaciones</h3><ul>{item.result.limitations.map((texto, i) => <li key={i}>{texto}</li>)}</ul></>}
  </div>;
}

function Permisos({ item, ocupado, comando }: {
  item: EvaluacionGuardada; ocupado: boolean; comando: (cuerpo: Record<string, unknown>, exito: string) => Promise<void>;
}) {
  const [concesiones, setConcesiones] = useState<Concesion[] | null>(null);
  const [estado, setEstado] = useState("");
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);

  async function cargar() {
    setEstado("");
    try {
      const respuesta = await peticion("/api/clinical/access-grants?" + new URLSearchParams({ limit: "50" }));
      const valor: { data: { items: Concesion[] } } = await respuesta.json();
      setConcesiones(valor.data.items.filter(concesion => concesion.estado === "vigente"));
    } catch { setEstado("No pudimos consultar tus permisos clínicos."); }
  }
  function compartir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget);
    void comando({ action: "share", analysisId: item.id, clinicalGrantId: datos.get("grant"), accepted: true },
      "Tu odontólogo podrá revisar esta evaluación mientras el permiso esté vigente.");
  }

  return <div className={styles.permissions}>
    <h3>Acceso profesional</h3>
    {item.status !== "completed" && <p>Las evaluaciones no evaluables no se comparten con el odontólogo.</p>}
    {item.shares.map(share => <div className={styles.consent} key={share.id}>
      <span>Compartida hasta {fechas.format(new Date(share.expiresAt))}</span>
      <button className={styles.button} type="button" disabled={ocupado}
        onClick={() => void comando({ action: "unshare", grantId: share.id }, "Acceso profesional retirado.")}>Quitar acceso</button>
    </div>)}
    {item.status === "completed" && <>
      {concesiones === null && <button type="button" className={styles.button} disabled={ocupado} onClick={() => void cargar()}>Compartir con mi odontólogo</button>}
      {concesiones?.length ? <form className={styles.share} onSubmit={compartir}>
        <label>Permiso clínico
          <select name="grant" required defaultValue="">
            <option value="" disabled>Elige un permiso</option>
            {concesiones.map(concesion => <option key={concesion.id} value={concesion.id}>
              {concesion.id.slice(0, 8)} · vence {fechas.format(new Date(concesion.expiresAt))}
            </option>)}
          </select>
        </label>
        <button className={styles.button} type="submit" disabled={ocupado}>Autorizar acceso a esta evaluación</button>
      </form> : concesiones ? <p>No tienes permisos clínicos vigentes. Puedes concederlos desde el perfil de tu odontólogo.</p> : null}
      {estado && <p role="status">{estado}</p>}
    </>}
    {!confirmarBorrado
      ? <button className={styles.button} type="button" disabled={ocupado} onClick={() => setConfirmarBorrado(true)}>Eliminar evaluación</button>
      : <div className={styles.consent} role="group" aria-label="Confirmar eliminación">
        <span>Se eliminarán la fotografía, el resultado y el acceso profesional. Esta acción no se puede deshacer.</span>
        <button className={styles.button} type="button" disabled={ocupado} onClick={() => void comando({ action: "delete", analysisId: item.id }, "Evaluación eliminada.")}>Sí, eliminar</button>
        <button className={styles.button} type="button" disabled={ocupado} onClick={() => setConfirmarBorrado(false)}>Cancelar</button>
      </div>}
  </div>;
}

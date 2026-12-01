"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { statusLabels } from "@/features/premium-vision/history";
import styles from "./citas-profesional.module.css";

type Region = { region_id: number; evaluable: boolean; level: string; illumination_warning: boolean };
type ItemSmile = { kind: "smile"; id: string; date: string; version: string; originalPath: string | null; overlayPath: string | null;
  result: { status: string; detected_regions: number; evaluable_regions: number; lighting_quality: string; regions: Region[]; limitations: string[] } };
type Deteccion = { category: { label_es: string }; confidence: number };
type ItemPremium = { kind: "premium"; id: string; date: string;
  result: { model: { identifier: string; version: string | null }; evaluation: { status: keyof typeof statusLabels; detections: Deteccion[]; limitations: string[] } } };
type Respuesta = { visible: boolean; count: number; items: (ItemSmile | ItemPremium)[] };

const fechas = new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" });
const LUZ: Record<string, string> = { adequate: "adecuada", review: "revisar", not_evaluable: "no evaluable" };
const TONO: Record<string, string> = { evaluable: "Evaluable", partially_evaluable: "Parcialmente evaluable", not_evaluable: "No evaluable" };

async function sesion() {
  const { data } = await getSupabaseBrowserClient().auth.getSession();
  return data.session?.access_token ?? null;
}

/** Evaluaciones que el paciente adjuntó a la cita; visibles solo si la cita está confirmada o atendida. */
export default function EvaluacionesAdjuntas({ citaId }: { citaId: string }) {
  const [estado, setEstado] = useState<{ kind: "cargando" } | { kind: "error" } | { kind: "listo"; datos: Respuesta }>({ kind: "cargando" });
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const { data, error } = await getSupabaseBrowserClient().rpc("appointment_evaluations_for_professional", { p_appointment_id: citaId });
      if (!vivo) return;
      if (error || !data || typeof data !== "object") setEstado({ kind: "error" });
      else setEstado({ kind: "listo", datos: data as unknown as Respuesta });
    })();
    return () => { vivo = false; };
  }, [citaId]);

  if (estado.kind === "cargando") return <p role="status" className={styles.vacio}>Cargando evaluaciones adjuntas…</p>;
  if (estado.kind === "error") return <p role="alert" className={styles.error}>No pudimos cargar las evaluaciones adjuntas.</p>;
  const { datos } = estado;
  if (!datos.visible) return <p className={styles.vacio}>Las evaluaciones adjuntas se muestran al confirmar la cita.</p>;
  if (!datos.items.length) return <p className={styles.vacio}>El paciente no tiene evaluaciones vigentes adjuntas a esta cita.</p>;
  return <div className={styles.adjuntas}>
    <p className={styles.aviso}>Predicciones automáticas orientativas. No son diagnósticos: confírmalas o corrígelas en el odontograma después de atender al paciente.</p>
    {datos.items.map(item => item.kind === "smile" ? <Smile key={item.id} item={item} /> : <Premium key={item.id} item={item} />)}
  </div>;
}

function Smile({ item }: { item: ItemSmile }) {
  const [foto, setFoto] = useState<{ original: string; overlay: string } | null>(null);
  const [mascara, setMascara] = useState(true);
  const [error, setError] = useState(false);
  const amarillas = item.result.regions.filter(r => r.evaluable && ["Leve", "Moderado", "Intenso"].includes(r.level));
  useEffect(() => () => { if (foto) { URL.revokeObjectURL(foto.original); if (foto.overlay) URL.revokeObjectURL(foto.overlay); } }, [foto]);

  async function verFoto() {
    setError(false);
    try {
      const token = await sesion();
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL, clave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      if (!token || !base || !clave || !item.originalPath) throw new Error("SIN_SESION");
      const descargar = async (ruta: string) => {
        const respuesta = await fetch(`${base}/storage/v1/object/authenticated/smile-analysis-private/${ruta.split("/").map(encodeURIComponent).join("/")}`,
          { headers: { apikey: clave, Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (!respuesta.ok) throw new Error("FOTO");
        return URL.createObjectURL(await respuesta.blob());
      };
      const [original, overlay] = await Promise.all([descargar(item.originalPath), item.overlayPath ? descargar(item.overlayPath).catch(() => "") : Promise.resolve("")]);
      setFoto({ original, overlay });
    } catch { setError(true); }
  }

  return <article className={styles.evaluacion}>
    <header><span className={styles.tipo}>Tonalidad · Smile V17</span><time>{fechas.format(new Date(item.date))}</time></header>
    <dl className={styles.metricas}>
      <div><dt>Estado</dt><dd>{TONO[item.result.status] ?? item.result.status}</dd></div>
      <div><dt>Regiones evaluables</dt><dd>{item.result.evaluable_regions}/{item.result.detected_regions}</dd></div>
      <div><dt>Con amarillo destacado</dt><dd>{amarillas.length}</dd></div>
      <div><dt>Iluminación</dt><dd>{LUZ[item.result.lighting_quality] ?? item.result.lighting_quality}</dd></div>
    </dl>
    {amarillas.length > 0 && <ul className={styles.chips}>{amarillas.map(r => <li key={r.region_id}>Región {r.region_id} · {r.level.toLowerCase()}{r.illumination_warning ? " · luz a revisar" : ""}</li>)}</ul>}
    {item.originalPath && (!foto
      ? <button type="button" className={styles.botonLinea} onClick={() => void verFoto()}>Ver fotografía</button>
      : <figure className={styles.foto}>
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- Imagen privada en memoria. */}
          <img src={foto.original} alt={`Fotografía del paciente del ${fechas.format(new Date(item.date))}`} />
          {/* eslint-disable-next-line @next/next/no-img-element -- Máscara privada en memoria. */}
          {foto.overlay && mascara && <img src={foto.overlay} alt="" aria-hidden="true" className={styles.mascara} />}
        </div>
        {foto.overlay && <label><input type="checkbox" checked={mascara} onChange={e => setMascara(e.target.checked)} /> Mostrar regiones del modelo</label>}
      </figure>)}
    {error && <p role="alert" className={styles.error}>No pudimos cargar la fotografía. El acceso puede haber cambiado.</p>}
    {item.result.limitations.length > 0 && <details><summary>Limitaciones</summary><ul>{item.result.limitations.map((t, i) => <li key={i}>{t}</li>)}</ul></details>}
    <small>Motor {item.version}</small>
  </article>;
}

function Premium({ item }: { item: ItemPremium }) {
  const grupos = new Map<string, { total: number; maxima: number }>();
  for (const d of item.result.evaluation.detections) {
    const actual = grupos.get(d.category.label_es) ?? { total: 0, maxima: 0 };
    grupos.set(d.category.label_es, { total: actual.total + 1, maxima: Math.max(actual.maxima, d.confidence) });
  }
  return <article className={styles.evaluacion}>
    <header><span className={styles.tipo}>Modelos especializados · Premium</span><time>{fechas.format(new Date(item.date))}</time></header>
    <p><strong>{statusLabels[item.result.evaluation.status] ?? item.result.evaluation.status}</strong></p>
    {grupos.size > 0 ? <ul className={styles.chips}>{[...grupos].map(([etiqueta, g]) =>
      <li key={etiqueta}>{etiqueta} · {g.total} {g.total === 1 ? "zona" : "zonas"} · confianza máx. {Math.round(g.maxima * 100)} %</li>)}</ul>
      : <p>El modelo no localizó zonas en esta fotografía. Una revisión clínica puede encontrar lo que la imagen no muestra.</p>}
    {item.result.evaluation.limitations.length > 0 && <details><summary>Limitaciones</summary><ul>{item.result.evaluation.limitations.map((t, i) => <li key={i}>{t}</li>)}</ul></details>}
    <small>{item.result.model.identifier}{item.result.model.version ? ` · ${item.result.model.version}` : ""}</small>
  </article>;
}

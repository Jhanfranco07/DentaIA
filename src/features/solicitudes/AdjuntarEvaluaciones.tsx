"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cargarEvaluacionesPropias, CONSENTIMIENTO_CITA, formatoFecha, type EvaluacionPropia, type TipoEvaluacion } from "./evaluaciones-cita";
import styles from "./compartir-cita.module.css";

export type Seleccion = { items: { kind: TipoEvaluacion; id: string }[]; acepta: boolean };

/** Selección opcional de evaluaciones guardadas para adjuntar a una cita real. */
export default function AdjuntarEvaluaciones({ valor, onChange }: { valor: Seleccion; onChange: (valor: Seleccion) => void }) {
  const [evaluaciones, setEvaluaciones] = useState<EvaluacionPropia[] | null>(null);
  useEffect(() => {
    let vivo = true;
    cargarEvaluacionesPropias().then(lista => { if (vivo) setEvaluaciones(lista); }).catch(() => { if (vivo) setEvaluaciones([]); });
    return () => { vivo = false; };
  }, []);
  const marcada = (item: EvaluacionPropia) => valor.items.some(x => x.kind === item.kind && x.id === item.id);
  function alternar(item: EvaluacionPropia, activo: boolean) {
    const items = activo
      ? [...valor.items, { kind: item.kind, id: item.id }].slice(0, 10)
      : valor.items.filter(x => !(x.kind === item.kind && x.id === item.id));
    onChange({ items, acepta: items.length ? valor.acepta : false });
  }

  return <fieldset className={styles.bloque}>
    <legend><h3>Adjuntar mis evaluaciones (opcional)</h3></legend>
    <p>Ayuda a tu odontólogo a preparar la consulta. Solo podrá verlas cuando confirme la cita.</p>
    {evaluaciones === null ? <p role="status">Consultando tus evaluaciones guardadas…</p>
      : !evaluaciones.length ? <p>Aún no tienes evaluaciones guardadas. Puedes <Link href="/analisis">evaluar tu sonrisa</Link> y adjuntarla después desde Mis resultados.</p>
      : <>
        <ul className={styles.lista}>{evaluaciones.map(item => <li key={item.kind + item.id}>
          <label className={styles.opcion}>
            <input type="checkbox" checked={marcada(item)} onChange={e => alternar(item, e.target.checked)} />
            <span><strong>{item.titulo}</strong><small>{formatoFecha(item.fecha)} · {item.detalle}</small></span>
          </label>
        </li>)}</ul>
        {valor.items.length > 0 && <label className={styles.consentimiento}>
          <input type="checkbox" checked={valor.acepta} onChange={e => onChange({ ...valor, acepta: e.target.checked })} /> {CONSENTIMIENTO_CITA}
        </label>}
      </>}
  </fieldset>;
}

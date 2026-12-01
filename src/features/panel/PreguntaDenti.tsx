"use client";

import { useState, type FormEvent } from "react";
import { Icono } from "@/components/Identidad";
import { EVENTO_ABRIR_DENTI } from "@/features/asistente/eventos";
import styles from "./panel.module.css";

const SUGERENCIAS = ["¿Cómo va mi rutina?", "¿Por qué sangran mis encías?", "¿Cómo tomo una buena foto de mis dientes?"];

/** Atajo del panel: abre a Denti con la pregunta ya enviada. No guarda ni envía nada por sí mismo. */
export default function PreguntaDenti() {
  const [texto, setTexto] = useState("");
  const preguntar = (pregunta?: string) => {
    window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_DENTI, { detail: { pregunta: pregunta?.trim().slice(0, 500) || undefined } }));
    setTexto("");
  };
  const enviar = (evento: FormEvent<HTMLFormElement>) => { evento.preventDefault(); preguntar(texto); };

  return <div className={styles.preguntaDenti}>
    <form onSubmit={enviar} className={styles.preguntaFormulario} role="search" aria-label="Preguntar a Denti">
      <span className={styles.preguntaIcono} aria-hidden="true"><Icono nombre="destello" size={18} /></span>
      <label htmlFor="pregunta-panel-denti" className="sr-only">Escribe una duda para Denti</label>
      <input id="pregunta-panel-denti" value={texto} maxLength={500} onChange={e => setTexto(e.target.value)} placeholder="Pregúntale a Denti sobre tu salud bucal…" autoComplete="off" />
      <button type="submit" aria-label={texto.trim() ? "Enviar pregunta a Denti" : "Abrir Denti"}><Icono nombre="flecha" size={18} /></button>
    </form>
    <div className={styles.preguntaSugerencias} aria-label="Preguntas frecuentes">
      {SUGERENCIAS.map(s => <button key={s} type="button" onClick={() => preguntar(s)}>{s}</button>)}
    </div>
  </div>;
}

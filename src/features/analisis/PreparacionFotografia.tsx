"use client";

import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import EncabezadoPortal from "@/components/EncabezadoPortal";
import { Icono } from "@/components/Identidad";
import styles from "./preparacion-fotografia.module.css";

/** Sonrisa ilustrada (no es una fotografía real) que sirve de modelo de encuadre. */
function Sonrisa({ className }: { className?: string }) {
  const boca = "M34 64C70 50 130 50 166 64 140 94 60 94 34 64Z";
  return <svg className={className} viewBox="0 0 200 128" aria-hidden="true">
    <defs><clipPath id="boca-prep"><path d={boca} /></clipPath></defs>
    <path d="M18 62C48 28 80 38 100 46c20-8 52-18 82 16-30 50-134 50-164 0Z" fill="#eaa198" />
    <path d="M18 62C48 28 80 38 100 46c20-8 52-18 82 16-6-4-14-6-22-7-40-6-80-6-120 0-8 1-16 3-22 7Z" fill="#d98a82" />
    <path d={boca} fill="#6b2f33" />
    <g clipPath="url(#boca-prep)">
      <rect x="30" y="50" width="140" height="10" fill="#f0a3a5" />
      {[44, 58, 72, 86, 100, 114, 128, 142].map((x, i) => <rect key={x} x={x} y={56} width={13} height={i === 3 || i === 4 ? 19 : 16} rx={4} fill="#fffdf8" stroke="#eadfd0" strokeWidth=".8" />)}
      {[52, 66, 80, 94, 108, 122, 136].map(x => <rect key={x} x={x} y={78} width={13} height={11} rx={3.5} fill="#f6efe3" stroke="#e2d6c4" strokeWidth=".8" />)}
    </g>
  </svg>;
}

/** Visor de encuadre: un teléfono que "enfoca" la sonrisa y confirma el encuadre. */
function VisorEncuadre() {
  return <div className={styles.visor} aria-hidden="true">
    <div className={styles.telefono}>
      <span className={styles.camaraFrontal} />
      <div className={styles.pantalla}>
        <Sonrisa className={styles.sonrisaVisor} />
        <span className={styles.guiaOvalo} />
        <span className={`${styles.esquina} ${styles.esquinaA}`} /><span className={`${styles.esquina} ${styles.esquinaB}`} />
        <span className={`${styles.esquina} ${styles.esquinaC}`} /><span className={`${styles.esquina} ${styles.esquinaD}`} />
        <span className={styles.escaneo} />
        <span className={styles.nivel}><i /></span>
      </div>
      <span className={styles.obturador} />
    </div>
    <span className={styles.confirmacion}><Icono nombre="check" size={15} /> Encuadre correcto</span>
    <span className={styles.chipLuz}><Icono nombre="destello" size={14} /> Luz uniforme</span>
  </div>;
}

type Requisito = { id: string; titulo: string; detalle: string; dibujo: ReactNode };

const REQUISITOS: Requisito[] = [
  { id: "luz", titulo: "Buena luz", detalle: "Luz natural o blanca, de frente y sin reflejos.",
    dibujo: <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="8" /><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M11.3 36.7l3.5-3.5M33.2 14.8l3.5-3.5" /></svg> },
  { id: "angulo", titulo: "Cámara de frente", detalle: "A la altura de tu boca, sin inclinarla.",
    dibujo: <svg viewBox="0 0 48 48"><rect x="15" y="6" width="18" height="36" rx="4" /><path d="M21 10h6" /><path d="M4 24h7M37 24h7" strokeDasharray="2 3" /><circle cx="24" cy="24" r="4" /></svg> },
  { id: "sonrisa", titulo: "Sonrisa natural", detalle: "Muestra los dientes superiores e inferiores.",
    dibujo: <svg viewBox="0 0 48 48"><path d="M8 20c10 14 22 14 32 0" /><path d="M11 22c8 4 18 4 26 0" /><path d="M18 24v4M24 25v5M30 24v4" /></svg> },
  { id: "filtros", titulo: "Sin filtros", detalle: "Sin retoques, zoom digital ni desenfoque.",
    dibujo: <svg viewBox="0 0 48 48"><path d="M10 38 30 18" /><path d="M30 10v4M36 16h4M34 12l2-2M26 22l4-4" /><path d="M8 8l32 32" className={styles.tachado} /></svg> },
];

type Modo = { id: string; titulo: string; detalle: string; correccion: string; calidad: number; clase: string };

const MODOS: Modo[] = [
  { id: "correcto", titulo: "Así sí", detalle: "Dientes visibles, luz pareja y cámara de frente.", correccion: "Mantén el teléfono a unos 20–30 cm de la boca, a su misma altura.", calidad: 96, clase: styles.modoCorrecto },
  { id: "sombra", titulo: "Sombras fuertes", detalle: "Ocultan el color real de los dientes.", correccion: "Ponte de frente a una ventana o a una luz blanca, no de lado.", calidad: 38, clase: styles.modoSombra },
  { id: "lateral", titulo: "Ángulo lateral", detalle: "Deforma la arcada y oculta piezas.", correccion: "Gira la cara hacia la cámara hasta ver ambos colmillos por igual.", calidad: 31, clase: styles.modoLateral },
  { id: "borroso", titulo: "Movida o borrosa", detalle: "Impide distinguir los bordes.", correccion: "Apoya los codos, toca la pantalla para enfocar y espera un segundo.", calidad: 22, clase: styles.modoBorroso },
  { id: "filtro", titulo: "Con filtro", detalle: "Altera la tonalidad de los dientes.", correccion: "Desactiva filtros, modo belleza y retoques automáticos de la cámara.", calidad: 18, clase: styles.modoFiltro },
];

/** Simulador 3D: la sonrisa se inclina con el puntero y muestra en vivo el efecto de cada error. */
function SimuladorFoto() {
  const [modoId, setModoId] = useState("correcto");
  const marco = useRef<HTMLDivElement>(null);
  const modo = MODOS.find(m => m.id === modoId) ?? MODOS[0];
  const correcto = modo.id === "correcto";

  function mover(event: PointerEvent<HTMLDivElement>) {
    const el = marco.current; if (!el || event.pointerType === "touch") return;
    const r = el.getBoundingClientRect();
    const x = (event.clientX - r.left) / r.width - .5, y = (event.clientY - r.top) / r.height - .5;
    el.style.setProperty("--ry", `${(x * 16).toFixed(2)}deg`);
    el.style.setProperty("--rx", `${(-y * 12).toFixed(2)}deg`);
    el.style.setProperty("--gx", `${((x + .5) * 100).toFixed(1)}%`);
    el.style.setProperty("--gy", `${((y + .5) * 100).toFixed(1)}%`);
  }
  function soltar() { const el = marco.current; if (!el) return; el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); }

  return <div className={styles.simulador}>
    <div className={styles.escenario} onPointerMove={mover} onPointerLeave={soltar}>
      <div ref={marco} className={`${styles.marco3d} ${modo.clase}`} data-correcto={correcto}>
        <span className={styles.capaFondo} />
        <span className={styles.capaSonrisa}><Sonrisa className={styles.sonrisaEjemplo} /></span>
        <span className={styles.capaSombra} />
        <span className={styles.capaDestellos} aria-hidden="true">✦ ✧ ✦</span>
        <span className={styles.reflejo} />
        <span key={modo.id} className={styles.flash} />
        <span className={styles.veredicto} data-correcto={correcto}>
          {correcto ? <Icono nombre="check" size={16} /> : <span aria-hidden="true">✕</span>} {modo.titulo}
        </span>
      </div>
      <span className={styles.sombraSuelo} aria-hidden="true" />
    </div>
    <div className={styles.calidad} aria-live="polite">
      <span>Calidad para el análisis</span>
      <strong data-correcto={correcto}>{correcto ? "Alta" : modo.calidad < 30 ? "Muy baja" : "Baja"}</strong>
      <span className={styles.calidadPista}><i style={{ width: `${modo.calidad}%` }} data-correcto={correcto} /></span>
    </div>
    <ul className={styles.modos} aria-label="Compara cómo afecta cada error a la fotografía">
      {MODOS.map(m => {
        const activo = m.id === modoId;
        return <li key={m.id}>
          <button type="button" className={styles.modo} aria-pressed={activo} data-correcto={m.id === "correcto"} onClick={() => setModoId(m.id)}>
            <span className={`${styles.miniatura} ${m.clase}`}><Sonrisa className={styles.sonrisaMini} /></span>
            <span className={styles.modoTexto}>
              <strong>{m.id === "correcto" ? <Icono nombre="check" size={15} /> : <span aria-hidden="true">✕</span>} {m.titulo}</strong>
              <small>{m.detalle}</small>
              <span className={styles.correccion}><span><Icono nombre="destello" size={14} /> {m.correccion}</span></span>
            </span>
          </button>
        </li>;
      })}
    </ul>
  </div>;
}

const RECORRIDO = [
  { icono: "camara" as const, titulo: "Toma o sube tu foto", detalle: "Usa la cámara con guía de encuadre o elige una imagen de tu galería." },
  { icono: "privacidad" as const, titulo: "Autoriza el análisis", detalle: "Nada se envía hasta que lo confirmes. El análisis tarda unos segundos." },
  { icono: "reporte" as const, titulo: "Recibe tu orientación", detalle: "Tonalidades visibles, posición dental y si conviene consultar a un profesional." },
];

export default function PreparacionFotografia({ onComenzar }: { onComenzar: () => void }) {
  const [listos, setListos] = useState<string[]>([]);
  const total = REQUISITOS.length;
  const avance = listos.length / total;
  const completo = listos.length === total;
  const alternar = (id: string) => setListos(actual => actual.includes(id) ? actual.filter(x => x !== id) : [...actual, id]);

  return <div className={styles.preparacion}>
    <EncabezadoPortal etiqueta="Análisis de sonrisa" titulo="Tu mejor sonrisa comienza con una buena fotografía."
      descripcion="Revisa estos cuatro puntos antes de tomar la foto. Una imagen clara permite una orientación más consistente."
      ilustracion={<VisorEncuadre />} />

    <section className={styles.lista} aria-labelledby="prep-lista-titulo">
      <div className={styles.listaCabecera}>
        <div>
          <h2 id="prep-lista-titulo">Antes de la foto</h2>
          <p>Marca cada punto cuando lo tengas listo. Es solo una ayuda: puedes continuar en cualquier momento.</p>
        </div>
        <div className={styles.medidor} data-completo={completo}>
          <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" className={styles.medidorPista} />
            <circle cx="22" cy="22" r="18" className={styles.medidorValor} pathLength={1} style={{ strokeDashoffset: 1 - avance }} /></svg>
          <span role="status" aria-live="polite"><strong>{listos.length} de {total}</strong>{completo ? "¡Todo listo!" : "puntos listos"}</span>
        </div>
      </div>
      <ul className={styles.requisitos}>
        {REQUISITOS.map(r => {
          const activo = listos.includes(r.id);
          return <li key={r.id}>
            <button type="button" className={styles.requisito} aria-pressed={activo} onClick={() => alternar(r.id)}>
              <span className={styles.dibujo} aria-hidden="true">{r.dibujo}</span>
              <span className={styles.requisitoTexto}><strong>{r.titulo}</strong><small>{r.detalle}</small></span>
              <span className={styles.casilla} aria-hidden="true"><Icono nombre="check" size={15} /></span>
            </button>
          </li>;
        })}
      </ul>
    </section>

    <section className={styles.comparacion} aria-labelledby="prep-comparacion-titulo">
      <div className={styles.comparacionCabecera}>
        <h2 id="prep-comparacion-titulo">Así debe verse tu foto</h2>
        <p>Toca cada caso para ver cómo cambia la imagen y cómo corregirlo. Mueve el cursor sobre la foto para inclinarla.</p>
      </div>
      <SimuladorFoto />
      <p className={styles.notaIlustracion}>Ilustraciones de encuadre, no resultados clínicos.</p>
    </section>

    <section className={styles.recorrido} aria-labelledby="prep-recorrido-titulo">
      <h2 id="prep-recorrido-titulo">Qué pasa después</h2>
      <ol>
        {RECORRIDO.map((paso, i) => <li key={paso.titulo}>
          <span className={styles.pasoNumero}>{i + 1}</span>
          <span className={styles.pasoIcono}><Icono nombre={paso.icono} size={20} /></span>
          <strong>{paso.titulo}</strong>
          <p>{paso.detalle}</p>
        </li>)}
      </ol>
    </section>

    <div className={styles.cierre} data-completo={completo}>
      <p><Icono nombre="privacidad" size={18} /> Solo se enviará tu fotografía al servicio de análisis después de que la selecciones y autorices su procesamiento. El resultado no es un diagnóstico.</p>
      <button type="button" className={styles.comenzar} onClick={onComenzar}>
        {completo ? "Todo listo, comenzar análisis" : "Comenzar análisis"} <Icono nombre="flecha" size={20} />
      </button>
    </div>
  </div>;
}

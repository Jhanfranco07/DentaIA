"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { MULTIMODELO_SCHEMA, type AnalisisMultimodelo as Analisis, type Caja } from "./contrato";
import { CABECERA_CONSENTIMIENTO, CONSENTIMIENTO_MULTIMODELO } from "./constantes";
import { dienteDe, modelosSinResultado, NOMBRE_MODELO, porcentaje, separarHallazgos, TEXTO_ESTADO_MODELO, textoFdi, TITULO_CALIDAD, TITULO_ESTADO } from "./presentacion";
import type { PremiumVisionCategory } from "../premium-vision/contract";
import { HISTORY_CONSENT_VERSION } from "../premium-vision/history";
import { CABECERA_GUARDAR, CABECERA_OPERACION } from "../analisis/smile-persistence";
import styles from "./multimodelo.module.css";

type Disponibilidad = { kind: "cargando" } | { kind: "oculto" } | { kind: "aviso"; texto: string } | { kind: "listo" };
type Fase = { kind: "inicio" } | { kind: "enviando" } | { kind: "error"; texto: string } | { kind: "resultado"; analisis: Analisis; guardado: "no_solicitado" | "guardado" | "error" | "no_guardable" };

const LADO_MAXIMO = 2048;

/** Redimensiona y vuelve a codificar en el navegador: reduce el envío y elimina metadatos EXIF (ubicación, dispositivo). */
async function prepararImagen(archivo: File): Promise<Blob> {
  const mapa = await createImageBitmap(archivo);
  try {
    const escala = Math.min(1, LADO_MAXIMO / Math.max(mapa.width, mapa.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.max(1, Math.round(mapa.width * escala));
    lienzo.height = Math.max(1, Math.round(mapa.height * escala));
    const ctx = lienzo.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
    return await new Promise<Blob>((ok, mal) => lienzo.toBlob(b => (b ? ok(b) : mal(new Error("blob"))), "image/jpeg", 0.92));
  } finally {
    mapa.close();
  }
}

async function token() {
  const { data } = await getSupabaseBrowserClient().auth.getSession();
  return data.session?.access_token ?? null;
}

function esAnalisis(v: unknown): v is { analisis: Analisis; guardado?: { id: string } | null; errorGuardado?: string } {
  if (!v || typeof v !== "object" || !("analisis" in v)) return false;
  const a = (v as { analisis: Partial<Analisis> }).analisis;
  return !!a && a.schema_version === MULTIMODELO_SCHEMA && Array.isArray(a.dientes) && Array.isArray(a.hallazgos)
    && !!a.imagen && typeof a.imagen.ancho === "number" && typeof a.imagen.alto === "number";
}

const rect = (c: Caja) => ({ x: c.x1, y: c.y1, width: c.x2 - c.x1, height: c.y2 - c.y1 });

export default function AnalisisMultimodelo({ archivo, vista, cubiertasPorSmile }: {
  archivo: File | null; vista: string; cubiertasPorSmile: PremiumVisionCategory[];
}) {
  const [disp, setDisp] = useState<Disponibilidad>({ kind: "cargando" });
  const [fase, setFase] = useState<Fase>({ kind: "inicio" });
  const [acepta, setAcepta] = useState(false);
  const [guardar, setGuardar] = useState(false);
  // Clave estable por fotografía: es el id de la evaluación DI-214 y hace idempotentes los reintentos.
  const operacion = useRef<{ archivo: File; id: string } | null>(null);
  const idGuardar = useId();
  const [capas, setCapas] = useState({ dientes: true, hallazgos: true });
  const [activo, setActivo] = useState<string | null>(null);
  const idConsentimiento = useId();

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const t = await token();
        if (!t) { if (vivo) setDisp({ kind: "oculto" }); return; }
        const r = await fetch("/api/premium/multimodelo", { headers: { Authorization: `Bearer ${t}` }, cache: "no-store", signal: AbortSignal.timeout(12_000) });
        const cuerpo: unknown = await r.json().catch(() => null);
        if (!vivo) return;
        const c = (cuerpo ?? {}) as { disponible?: boolean; motivo?: string };
        if (r.ok && c.disponible === true) setDisp({ kind: "listo" });
        else if (c.motivo === "SERVICE_NOT_APPROVED") setDisp({ kind: "aviso", texto: "El análisis Premium por modelos está en pausa: el servicio remoto no cumple la configuración aprobada." });
        else if (c.motivo === "PROVIDER_UNAVAILABLE") setDisp({ kind: "aviso", texto: "El análisis Premium por modelos no responde ahora. Vuelve a intentarlo en unos minutos." });
        else setDisp({ kind: "oculto" });
      } catch {
        if (vivo) setDisp({ kind: "oculto" });
      }
    })();
    return () => { vivo = false; };
  }, []);

  const separados = useMemo(() => fase.kind === "resultado" ? separarHallazgos(fase.analisis.hallazgos, cubiertasPorSmile) : null, [fase, cubiertasPorSmile]);

  async function analizar() {
    if (!archivo || !acepta) return;
    setFase({ kind: "enviando" });
    try {
      const t = await token();
      if (!t) throw new Error("Inicia sesión para usar el análisis Premium.");
      const cabeceras: Record<string, string> = { Authorization: `Bearer ${t}`, [CABECERA_CONSENTIMIENTO]: CONSENTIMIENTO_MULTIMODELO };
      if (guardar) {
        // Consentimiento longitudinal DI-214 explícito (idempotente) antes de pedir el guardado.
        const aceptado = await fetch("/api/patient/premium-history", {
          method: "POST", cache: "no-store", credentials: "same-origin",
          headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "consent_accept", purpose: "premium_history_results", version: HISTORY_CONSENT_VERSION, accepted: true }),
        });
        if (!aceptado.ok) throw new Error("No pudimos registrar tu autorización para guardar en el Historial Premium. Desmarca el guardado o inténtalo de nuevo.");
        if (operacion.current?.archivo !== archivo) operacion.current = { archivo, id: crypto.randomUUID() };
        cabeceras[CABECERA_GUARDAR] = "1";
        cabeceras[CABECERA_OPERACION] = operacion.current.id;
      }
      const imagen = await prepararImagen(archivo);
      const form = new FormData();
      form.set("image", imagen, "captura.jpg");
      const r = await fetch("/api/premium/multimodelo", { method: "POST", body: form, cache: "no-store", headers: cabeceras });
      const cuerpo: unknown = await r.json().catch(() => null);
      if (!r.ok) throw new Error(cuerpo && typeof cuerpo === "object" && "detail" in cuerpo ? String(cuerpo.detail) : "No se pudo completar el análisis.");
      if (!esAnalisis(cuerpo)) throw new Error("El resultado recibido no es válido y se descartó.");
      setFase({ kind: "resultado", analisis: cuerpo.analisis,
        guardado: !guardar ? "no_solicitado" : cuerpo.guardado ? "guardado" : cuerpo.errorGuardado === "NOT_PERSISTABLE" ? "no_guardable" : "error" });
    } catch (causa) {
      setFase({ kind: "error", texto: causa instanceof Error ? causa.message : "No se pudo completar el análisis." });
    }
  }

  if (disp.kind === "cargando" || disp.kind === "oculto") return null;
  if (disp.kind === "aviso") return <aside className={styles.aviso} role="status">{disp.texto}</aside>;

  const a = fase.kind === "resultado" ? fase.analisis : null;
  const mostrarCapas = a && (a.estado === "completo" || a.estado === "parcial") && (a.modelos.toothseg === "ok" || a.modelos.detect === "ok");

  return (
    <section className={styles.tarjeta} aria-labelledby="mm-titulo">
      <header className={styles.cabecera}>
        <div>
          <span className={styles.distintivo}>Premium</span>
          <h2 id="mm-titulo">Análisis por modelos especializados</h2>
          <p>Revisa la calidad de la foto, separa cada diente visible y localiza zonas que conviene mostrar a tu odontólogo.</p>
        </div>
        {a && <span className={styles.revision}>Pendiente de revisión profesional</span>}
      </header>

      {!a && <div className={styles.inicio}>
        <label className={styles.consentimiento} htmlFor={idConsentimiento}>
          <input id={idConsentimiento} type="checkbox" checked={acepta} onChange={e => setAcepta(e.target.checked)} disabled={fase.kind === "enviando"} />
          <span>Autorizo el envío temporal de esta fotografía, sin mis datos personales, al servicio de modelos de DentaIA. La foto no se guarda.</span>
        </label>
        <label className={styles.consentimiento} htmlFor={idGuardar}>
          <input id={idGuardar} type="checkbox" checked={guardar} onChange={e => setGuardar(e.target.checked)} disabled={fase.kind === "enviando"} />
          <span>Guardar el resultado en mi Historial Premium (opcional) para compararlo con evaluaciones futuras. Puedo eliminarlo o retirar esta autorización desde Mis resultados.</span>
        </label>
        <button type="button" className={styles.primario} onClick={() => void analizar()} disabled={!archivo || !acepta || fase.kind === "enviando"} aria-busy={fase.kind === "enviando"}>
          {fase.kind === "enviando" ? "Analizando con los modelos…" : "Analizar con modelos Premium"}
        </button>
        {fase.kind === "enviando" && <p className={styles.nota} role="status">Puede tardar hasta un minuto si el servicio acaba de iniciarse.</p>}
        {fase.kind === "error" && <p className={styles.error} role="alert">{fase.texto}</p>}
      </div>}

      {a && <div className={styles.cuerpo} aria-live="polite">
        {fase.kind === "resultado" && fase.guardado === "guardado" && <p className={styles.nota} role="status">Resultado guardado en tu Historial Premium. Consúltalo y compáralo en <Link href="/resultados">Mis resultados</Link>.</p>}
        {fase.kind === "resultado" && fase.guardado === "no_guardable" && <p className={styles.nota} role="status">Este resultado no se guardó: el detector no produjo una evaluación utilizable para el historial.</p>}
        {fase.kind === "resultado" && fase.guardado === "error" && <p className={styles.error} role="alert">El análisis terminó, pero no se pudo guardar en tu Historial Premium.</p>}
        <div className={styles.resumen}>
          <div data-estado={a.calidad.estado}>
            <span>Control de calidad</span>
            <strong>{TITULO_CALIDAD[a.calidad.estado]}</strong>
            <small>Confianza {porcentaje(a.calidad.confianza)}</small>
          </div>
          <div data-modelo={a.modelos.toothseg}><span>Dientes segmentados</span><strong>{a.modelos.toothseg === "ok" ? a.dientes.length : "—"}</strong>
            <small>{a.modelos.toothseg !== "ok" ? TEXTO_ESTADO_MODELO[a.modelos.toothseg] : a.modelos.fdi !== "ok" ? `Números FDI: ${TEXTO_ESTADO_MODELO[a.modelos.fdi].toLowerCase()}` : a.fdi.ambiguos ? `${a.fdi.ambiguos} con número ambiguo` : "Números FDI solo como candidatos"}</small></div>
          <div data-modelo={a.modelos.detect}><span>Zonas localizadas</span><strong>{a.modelos.detect === "ok" ? a.hallazgos.length : "—"}</strong>
            <small>{a.modelos.detect !== "ok" ? TEXTO_ESTADO_MODELO[a.modelos.detect] : separados?.coincidentes.length ? `${separados.coincidentes.length} ${separados.coincidentes.length === 1 ? "coincide" : "coinciden"} con el análisis básico` : "Para revisar con tu odontólogo"}</small></div>
        </div>

        {a.estado !== "completo" && <p className={a.estado === "parcial" ? styles.nota : styles.error} role="status">
          <strong>{TITULO_ESTADO[a.estado]}.</strong>{" "}
          {a.estado === "calidad_rechazada" ? `${a.calidad.motivos.join(" ") || "La imagen no es adecuada."} Toma otra foto con buena luz, de frente y enfocada.`
            : a.estado === "parcial" ? `Se muestran los modelos que funcionaron. ${modelosSinResultado(a).join(". ") || "Se descartaron datos no válidos o la calidad es dudosa"}.`
              : "No se pudo verificar la calidad de la foto. Inténtalo de nuevo más tarde."}
        </p>}

        {mostrarCapas && <div className={styles.visor}>
          <figure className={styles.figura}>
            <div className={styles.lienzo}>
              {vista && <img src={vista} alt="Tu fotografía original" />}
              <svg viewBox={`0 0 ${a.imagen.ancho} ${a.imagen.alto}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                {capas.dientes && a.dientes.map(d => <g key={`d${d.id}`} className={styles.diente} data-activo={activo === `d${d.id}`}>
                  {d.mascara && <image href={d.mascara} {...rect(d.caja)} preserveAspectRatio="none" />}
                  <rect {...rect(d.caja)} rx={6} />
                </g>)}
                {capas.hallazgos && a.hallazgos.map((h, i) => <g key={`h${h.id}`} className={styles.hallazgo} data-activo={activo === `h${h.id}`}>
                  <rect {...rect(h.caja)} rx={4} />
                  <text x={h.caja.x1 + 6} y={h.caja.y1 + Math.max(20, a.imagen.alto * 0.03)} fontSize={Math.max(18, a.imagen.alto * 0.03)}>{i + 1}</text>
                </g>)}
              </svg>
            </div>
            <figcaption>Recuadros calculados por los modelos sobre tu foto. No indican diagnóstico.</figcaption>
          </figure>
          <div className={styles.lateral}>
            <fieldset className={styles.capas}>
              <legend>Mostrar</legend>
              {a.modelos.toothseg === "ok" && <label><input type="checkbox" checked={capas.dientes} onChange={e => setCapas(c => ({ ...c, dientes: e.target.checked }))} /><i className={styles.muestraDiente} /> Dientes</label>}
              {a.modelos.detect === "ok" && <label><input type="checkbox" checked={capas.hallazgos} onChange={e => setCapas(c => ({ ...c, hallazgos: e.target.checked }))} /><i className={styles.muestraHallazgo} /> Zonas localizadas</label>}
            </fieldset>

            <h3>Zonas localizadas</h3>
            {a.modelos.detect !== "ok" ? <p className={styles.vacio}>{NOMBRE_MODELO.detect}: {TEXTO_ESTADO_MODELO[a.modelos.detect].toLowerCase()}. El resto del análisis sigue disponible.</p>
              : a.hallazgos.length === 0 ? <p className={styles.vacio}>Los modelos no marcaron zonas por encima de su umbral. Esto no descarta alteraciones.</p>
              : <ol className={styles.lista}>
                {a.hallazgos.map((h, i) => {
                  const diente = dienteDe(a, h.dienteRelacionado);
                  const coincide = separados?.coincidentes.includes(h);
                  return <li key={h.id} onMouseEnter={() => setActivo(`h${h.id}`)} onMouseLeave={() => setActivo(null)} onFocus={() => setActivo(`h${h.id}`)} onBlur={() => setActivo(null)} tabIndex={0}>
                    <b>{i + 1}</b>
                    <div><strong>{h.etiqueta}</strong>
                      <small>Confianza del modelo {porcentaje(h.confianza)}{diente ? ` · ${textoFdi(diente)}` : ""}</small>
                      {coincide && <small className={styles.coincide}>También aparece en el análisis básico de arriba.</small>}
                    </div>
                  </li>;
                })}
              </ol>}
          </div>
        </div>}

        {mostrarCapas && a.dientes.length > 0 && <details className={styles.detalle}>
          <summary>Dientes y números FDI candidatos ({a.dientes.length})</summary>
          <p>El número FDI identifica cada pieza dental. Aquí solo hay candidatos: si hay más de uno, no elegimos ninguno y tu odontólogo debe confirmarlo.</p>
          <div className={styles.tablaWrap}><table>
            <thead><tr><th scope="col">Diente</th><th scope="col">Arcada</th><th scope="col">Número FDI</th><th scope="col">Confianza</th><th scope="col">Estado</th></tr></thead>
            <tbody>{a.dientes.map((d, i) => <tr key={d.id} onMouseEnter={() => setActivo(`d${d.id}`)} onMouseLeave={() => setActivo(null)}>
              <th scope="row">{i + 1}</th><td>{d.arcada ?? "—"}</td><td data-ambiguo={d.ambiguo}>{textoFdi(d)}</td><td>{porcentaje(d.confianza)}</td><td>Por confirmar</td>
            </tr>)}</tbody>
          </table></div>
        </details>}

        <details className={styles.detalle}>
          <summary>Limitaciones y trazabilidad</summary>
          <ul>{a.limitaciones.map(l => <li key={l}>{l}</li>)}</ul>
          <dl className={styles.versiones}>
            {(Object.keys(a.modelos) as Array<keyof typeof a.modelos>).map(m => <div key={m}><dt>{NOMBRE_MODELO[m]}</dt><dd>{TEXTO_ESTADO_MODELO[a.modelos[m]]}</dd></div>)}
          </dl>
          <p>DentaLesionSeg no se ejecuta para DentaIA mientras su licencia esté pendiente{a.garantiaLesionSeg === "con_seleccion" ? " (excluido en cada solicitud y verificado en la respuesta)" : a.garantiaLesionSeg === "sin_lesionseg" ? " (desactivado en el servicio y verificado en la respuesta)" : ""}. DentaDepth tampoco se usa.</p>
          <dl className={styles.versiones}>
            {a.versiones.map(v => <div key={v.modulo}><dt>{v.modulo}</dt><dd>{[v.ejecucion, v.checkpoint, v.sha256 && `sha256 ${v.sha256}`].filter(Boolean).join(" · ") || "reglas"}</dd></div>)}
          </dl>
          <p>Ejecución {a.ejecucion}</p>
        </details>

        <div className={styles.acciones}>
          <button type="button" className={styles.secundario} onClick={() => { setFase({ kind: "inicio" }); setAcepta(false); }}>Analizar de nuevo</button>
        </div>
      </div>}
    </section>
  );
}

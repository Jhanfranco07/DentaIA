"use client";

import { useEffect, useRef } from "react";
import { suscribirNivelVoz } from "@/lib/voz/nivelVoz";
import styles from "./mascota.module.css";

export type EstadoMascota = "reposo" | "escuchando" | "pensando" | "hablando";

const ETIQUETAS: Record<EstadoMascota, string> = {
  reposo: "Denti, la mascota dental sonriente de DentaIA",
  escuchando: "Denti te está escuchando",
  pensando: "Denti está pensando",
  hablando: "Denti está hablando",
};

/**
 * Denti: mascota vectorial original con animaciones CSS. Sin imágenes ni peticiones externas.
 * Al hablar con voz natural la boca sigue el volumen real del audio; con la voz del navegador usa un ritmo genérico.
 */
export default function MascotaDenti({ pequeno = false, grande = false, pensando = false, estado }: {
  pequeno?: boolean; grande?: boolean; pensando?: boolean; estado?: EstadoMascota;
}) {
  const actual: EstadoMascota = estado ?? (pensando ? "pensando" : "reposo");
  const raiz = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const nodo = raiz.current;
    if (actual !== "hablando" || !nodo) return;
    let suave = 0;
    const quitar = suscribirNivelVoz(nivel => {
      // Suavizado: abre rápido y cierra un poco más lento, como una boca real.
      suave = nivel > suave ? suave + (nivel - suave) * 0.6 : suave + (nivel - suave) * 0.25;
      nodo.style.setProperty("--boca", (0.12 + suave * 0.88).toFixed(3));
      nodo.dataset.nivel = "real";
    });
    return () => { quitar(); nodo.style.removeProperty("--boca"); delete nodo.dataset.nivel; };
  }, [actual]);

  return (
    <span ref={raiz} data-estado={actual}
      className={[styles.escena, pequeno ? styles.pequeno : "", grande ? styles.grande : "", actual === "pensando" ? styles.pensando : ""].join(" ")}
      role="img" aria-label={ETIQUETAS[actual]}>
      <svg viewBox="0 0 112 116" fill="none" xmlns="http://www.w3.org/2000/svg" className={styles.dibujo} aria-hidden="true">
        <ellipse cx="55" cy="108" rx="34" ry="5" fill="#0B5665" fillOpacity=".10"/>
        <g className={styles.piernas} stroke="#317B8E" strokeWidth="4" strokeLinecap="round">
          <path d="M46 95 42 106M68 95 73 106"/>
        </g>
        <g className={styles.brazoIzq} stroke="#317B8E" strokeWidth="4" strokeLinecap="round">
          <path d="M27 59 14 65 7 57"/>
        </g>
        <g className={styles.brazoDer} stroke="#16839A" strokeWidth="5" strokeLinecap="round">
          <path d="M82 58 95 47 99 36M95 47 106 46"/>
        </g>
        <path d="M57 13C44 5 27 6 20 24c-8 20 2 35 7 48 7 21 11 33 20 31 8-2 6-28 12-28 7 0 4 26 12 28 9 2 13-19 19-35 6-17 12-34 3-49C85 6 71 7 57 13Z"
          fill="url(#dentiBody)" stroke="#087D91" strokeWidth="2.5" strokeLinejoin="round"/>
        <path d="M29 27C37 13 44 17 48 20" stroke="#FFF" strokeWidth="5" strokeLinecap="round" opacity=".88"/>
        <ellipse cx="38" cy="57" rx="9" ry="5" fill="#FFC2CB" opacity=".7"/>
        <ellipse cx="78" cy="57" rx="9" ry="5" fill="#FFACBB" opacity=".8"/>
        <g className={styles.ojos} fill="#174358">
          <ellipse cx="44" cy="45" rx="3.6" ry="5.3"/>
          <ellipse cx="70" cy="45" rx="4.2" ry="6.6"/>
          <circle cx="45.2" cy="43" r="1.2" fill="#fff"/>
          <circle cx="71.4" cy="42.6" r="1.4" fill="#fff"/>
        </g>
        <g className={styles.sonrisa}>
          <path d="M46 62C52 71 64 71 71 61" stroke="#17465C" strokeWidth="3.2" strokeLinecap="round"/>
          <path d="M53 65h11" stroke="#ECAEB1" strokeWidth="2" strokeLinecap="round"/>
        </g>
        <g className={styles.bocaAbierta}>
          <path d="M46 61.5C46 61.5 52 61 58.5 61S71 61.5 71 61.5C70 71 65 75 58.5 75S47 71 46 61.5Z" fill="#17465C" stroke="#17465C" strokeWidth="2" strokeLinejoin="round"/>
          <path d="M51 70.5C53.5 67.5 63.5 67.5 66 70.5C64 73.5 61.5 74.5 58.5 74.5S53 73.5 51 70.5Z" fill="#F08A9B"/>
          <path d="M49 62.2h19" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"/>
        </g>
        <g className={styles.ondas} stroke="#16839A" strokeWidth="2.6" strokeLinecap="round" fill="none">
          <path d="M8 36c-3 4-3 9 0 13"/>
          <path d="M2 31c-5 7-5 16 0 23"/>
        </g>
        <path className={styles.estrella} d="M85 16 87 8l3 8 8 2-8 3-3 8-2-8-8-3 8-2Z" fill="#F4C76B"/>
        <defs><linearGradient id="dentiBody" x1="22" y1="10" x2="91" y2="104" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff"/><stop offset=".6" stopColor="#EBFAFB"/><stop offset="1" stopColor="#B5E7E9"/>
        </linearGradient></defs>
      </svg>
    </span>
  );
}

import localFont from "next/font/local";

/*
 * Fuentes autoalojadas (subconjunto latino, variables, licencia SIL OFL 1.1).
 * Se sirven desde el propio proyecto: ni el build ni el navegador contactan servidores externos,
 * lo que mantiene el aislamiento de red de la suite E2E.
 */

/** Titulares del portal paciente: grotesca con carácter óptico, usada solo en encabezados. */
const titulares = localFont({
  src: "./fuentes/bricolage-grotesque-latin.woff2",
  variable: "--fuente-titular", display: "swap", weight: "500 800",
  fallback: ["system-ui", "Segoe UI", "Arial", "sans-serif"],
});

/** Texto corrido: sans humanista de alta legibilidad para lectura de indicaciones de salud. */
const texto = localFont({
  src: "./fuentes/figtree-latin.woff2",
  variable: "--fuente-texto", display: "swap", weight: "300 900",
  fallback: ["system-ui", "Segoe UI", "Arial", "sans-serif"],
});

export const clasesFuentesPortal = `${titulares.variable} ${texto.variable}`;

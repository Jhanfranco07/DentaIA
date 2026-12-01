import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { GUIAS_BUCALES } from "@/features/buenas-practicas/contenido";
import { responderOrientacion } from "@/features/asistente/motor";
import {
  AYUDA_VOZ, FRASES_DENTI, GUIAS_MODULO, explicarModulo, frasePuedoLlevarte, fraseTeLlevo, presentarModulo, saludoConversacion,
} from "@/features/asistente/guiaModulos";

/**
 * Autoriza qué textos pueden convertirse en voz natural.
 * Solo se aceptan (a) respuestas emitidas por /api/asistente/chat y firmadas para ese paciente, o
 * (b) frases fijas de Denti que forman parte del catálogo local. Cualquier otro texto se rechaza.
 */
const VERSION = "v1";
const VIGENCIA_MS = 2 * 60 * 60 * 1000;

/** Clave de firma derivada; nunca se usa la API key directamente ni se expone. */
function claveFirma(): Buffer | null {
  const base = process.env.ELEVENLABS_API_KEY?.trim();
  if (!base) return null;
  return createHmac("sha256", base).update("dentaia:denti-voz:firma:v1").digest();
}

export const normalizarTexto = (texto: string) => texto.replace(/\s+/g, " ").trim();
const huella = (texto: string) => createHash("sha256").update(normalizarTexto(texto)).digest("hex");
const mac = (clave: Buffer, userId: string, exp: number, texto: string) =>
  createHmac("sha256", clave).update(`${VERSION}|${userId}|${exp}|${huella(texto)}`).digest("base64url");

/** Firma una respuesta de Denti para el paciente que la recibió. Devuelve null si la voz natural no está configurada. */
export function firmarRespuestaDenti(userId: string, texto: string, ahora = Date.now()): string | null {
  const clave = claveFirma();
  if (!clave) return null;
  const exp = ahora + VIGENCIA_MS;
  return `${exp}.${mac(clave, userId, exp, texto)}`;
}

export function verificarFirmaRespuesta(userId: string, texto: string, firma: string, ahora = Date.now()): boolean {
  const clave = claveFirma();
  const partes = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(firma);
  if (!clave || !partes) return false;
  const exp = Number(partes[1]);
  if (!Number.isSafeInteger(exp) || exp < ahora || exp > ahora + VIGENCIA_MS) return false;
  const esperado = Buffer.from(mac(clave, userId, exp, texto));
  const recibido = Buffer.from(partes[2]);
  return esperado.length === recibido.length && timingSafeEqual(esperado, recibido);
}

/* Preguntas de sondeo que recorren cada rama fija de responderOrientacion (sin observaciones de fotos). */
const SONDEOS = [
  "hola", "precio de una limpieza", "me sangra la encía", "sensibilidad al frío", "mal aliento",
  "cómo tomo una buena foto", "privacidad de mis datos", "mancha amarilla", "rutina de cepillado", "plan premium",
  "dolor insoportable",
];

/* Títulos de destino que usa detectarDestinoDenti para los módulos. */
const DESTINOS_MODULO = ["Preparar fotografía dental", "Mis resultados dentales", "Mis rutinas", "Solicitudes de atención", "Directorio de odontólogos", "Mi plan Premium"];

let catalogo: Set<string> | null = null;
function catalogoLocal(): Set<string> {
  if (catalogo) return catalogo;
  const textos: string[] = [AYUDA_VOZ, ...Object.values(FRASES_DENTI), saludoConversacion(null)];
  for (const sondeo of SONDEOS) textos.push(responderOrientacion(sondeo).texto);
  for (const guia of GUIAS_MODULO) textos.push(explicarModulo(guia), presentarModulo(guia), saludoConversacion(guia));
  const titulos = [...GUIAS_MODULO.map(g => g.titulo), ...GUIAS_BUCALES.map(g => g.titulo), ...DESTINOS_MODULO];
  for (const titulo of titulos) textos.push(fraseTeLlevo(titulo), frasePuedoLlevarte(titulo));
  catalogo = new Set(textos.map(normalizarTexto));
  return catalogo;
}

export function esTextoLocalAutorizado(texto: string): boolean {
  return catalogoLocal().has(normalizarTexto(texto));
}

/** Rechaza textos con identificadores personales: correos, enlaces, DNI, teléfonos o números largos. */
export function contieneDatosSensibles(texto: string): boolean {
  return /[\w.+-]+@[\w-]+\.[\w.-]+/.test(texto)
    || /\bhttps?:\/\/|\bwww\./i.test(texto)
    || /(?<!\d)\d{8}(?!\d)/.test(texto)
    || /(?<!\d)(?:\+?51[\s-]?)?9\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d)/.test(texto)
    || /\d{9,}/.test(texto.replace(/[\s-]/g, ""));
}

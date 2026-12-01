import "server-only";

import { createHash } from "node:crypto";

/**
 * Limitador de consumo de voz natural (ElevenLabs plan gratuito: 10 000 créditos/mes).
 * - Por paciente: solo un freno anti-abuso de ráfagas (600 frases nuevas por hora, 10 por minuto de media).
 *   No hay tope diario propio: un paciente puede usar la voz natural todo el tiempo que permita el tope mensual.
 *   Las frases servidas desde la caché del servidor no gastan créditos y no cuentan para ningún límite.
 * - Global: caracteres por mes (ELEVENLABS_LIMITE_MENSUAL, por defecto 9 000 para dejar margen).
 * Usa Upstash Redis de forma atómica. Sin Redis: memoria local solo en desarrollo; en producción se deniega.
 */
export const LIMITES_VOZ = { peticionesHora: 600, caracteresMesPorDefecto: 9000 } as const;
export type ResultadoLimite = "ok" | "peticiones" | "diario" | "mensual" | "no_disponible";

const CODIGOS: ResultadoLimite[] = ["ok", "peticiones", "diario", "mensual"];
const SCRIPT = [
  "local r=tonumber(redis.call('GET',KEYS[1]) or '0')",
  "local u=tonumber(redis.call('GET',KEYS[2]) or '0')",
  "local m=tonumber(redis.call('GET',KEYS[3]) or '0')",
  "local c=tonumber(ARGV[1])",
  "if r+1>tonumber(ARGV[2]) then return 1 end",
  "if c>0 and m+c>tonumber(ARGV[4]) then return 3 end",
  "if c>0 and u+c>tonumber(ARGV[3]) then return 2 end",
  "redis.call('INCR',KEYS[1]) if r==0 then redis.call('EXPIRE',KEYS[1],3600) end",
  "if c>0 then redis.call('INCRBY',KEYS[2],c) if u==0 then redis.call('EXPIRE',KEYS[2],86400) end",
  "redis.call('INCRBY',KEYS[3],c) if m==0 then redis.call('EXPIRE',KEYS[3],3024000) end end",
  "return 0",
].join("\n");

export function limiteMensual(): number {
  const valor = Number(process.env.ELEVENLABS_LIMITE_MENSUAL);
  return Number.isInteger(valor) && valor > 0 && valor <= 1_000_000 ? valor : LIMITES_VOZ.caracteresMesPorDefecto;
}

function claves(userId: string, ahora: Date) {
  const id = createHash("sha256").update(userId).digest("hex");
  const dia = ahora.toISOString().slice(0, 10);
  const mes = ahora.toISOString().slice(0, 7);
  return [`dentaia:denti-voz:v1:req:${id}`, `dentaia:denti-voz:v1:dia:${dia}:${id}`, `dentaia:denti-voz:v1:mes:${mes}`];
}

/* Respaldo en memoria exclusivo para desarrollo local. */
const memoria = new Map<string, { valor: number; vence: number }>();
function consumirEnMemoria(k: string[], caracteres: number, ahora: number): ResultadoLimite {
  const leer = (clave: string) => { const e = memoria.get(clave); return e && e.vence > ahora ? e.valor : 0; };
  const sumar = (clave: string, n: number, ttl: number) => {
    const e = memoria.get(clave);
    memoria.set(clave, e && e.vence > ahora ? { valor: e.valor + n, vence: e.vence } : { valor: n, vence: ahora + ttl * 1000 });
  };
  if (leer(k[0]) + 1 > LIMITES_VOZ.peticionesHora) return "peticiones";
  if (caracteres > 0 && leer(k[2]) + caracteres > limiteMensual()) return "mensual";
  if (caracteres > 0 && leer(k[1]) + caracteres > limiteMensual()) return "diario";
  sumar(k[0], 1, 3600);
  if (caracteres > 0) { sumar(k[1], caracteres, 86400); sumar(k[2], caracteres, 3024000); }
  return "ok";
}
export function reiniciarLimiteMemoria() { memoria.clear(); }

/**
 * Registra una frase que se enviará al proveedor y sus caracteres.
 * Con `caracteres` = 0 (respuesta desde caché) no consume nada: no gasta créditos.
 */
export async function consumirVoz(userId: string, caracteres: number, ahora = new Date()): Promise<ResultadoLimite> {
  if (caracteres <= 0) return "ok";
  const k = claves(userId, ahora);
  const redis = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const secreto = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!redis || !secreto) return process.env.NODE_ENV === "production" ? "no_disponible" : consumirEnMemoria(k, caracteres, ahora.getTime());
  try {
    const url = new URL(redis);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return "no_disponible";
    const respuesta = await fetch(url, {
      method: "POST", cache: "no-store", redirect: "error",
      headers: { Authorization: `Bearer ${secreto}`, "Content-Type": "application/json" },
      body: JSON.stringify(["EVAL", SCRIPT, 3, ...k, caracteres, LIMITES_VOZ.peticionesHora, limiteMensual(), limiteMensual()]),
      signal: AbortSignal.timeout(2500),
    });
    if (!respuesta.ok) return "no_disponible";
    const json: unknown = await respuesta.json();
    const resultado = (json as { result?: unknown } | null)?.result;
    return typeof resultado === "number" && CODIGOS[resultado] ? CODIGOS[resultado] : "no_disponible";
  } catch { return "no_disponible"; }
}

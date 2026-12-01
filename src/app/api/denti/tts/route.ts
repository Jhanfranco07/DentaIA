import "server-only";

import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/supabase/server-auth";
import { rolesDesdeAppMetadata } from "@/features/autorizacion/roles";
import { textoParaVoz } from "@/features/asistente/guiaModulos";
import { configuracionElevenLabs, ErrorElevenLabs, sintetizarVoz } from "@/lib/elevenlabs/tts";
import { contieneDatosSensibles, esTextoLocalAutorizado, verificarFirmaRespuesta } from "@/lib/denti/autorizacionVoz";
import { consumirVoz } from "@/lib/denti/limiteVoz";
import { guardarCacheVoz, leerCacheVoz, recortarParaVoz } from "@/lib/denti/cacheVoz";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TEXTO = 1200;
const MAX_CUERPO = 4_000;

const CABECERAS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const reply = (status: number, data: Record<string, unknown>) => NextResponse.json(data, { status, headers: CABECERAS });

async function pacienteAutorizado(req: Request) {
  const user = await getUserFromRequest(req).catch(() => null);
  if (!user || user.is_anonymous || !user.email_confirmed_at
    || !rolesDesdeAppMetadata(user.app_metadata).includes("paciente")) return null;
  return user;
}

/** Indica si la voz natural está disponible, sin revelar configuración. */
export async function GET(req: Request) {
  if (!await pacienteAutorizado(req)) return reply(403, { error: "Acceso reservado a pacientes autenticados." });
  return reply(200, { disponible: configuracionElevenLabs() !== null });
}

export async function POST(req: Request) {
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return reply(415, { codigo: "invalido" });
  const user = await pacienteAutorizado(req);
  if (!user) return reply(403, { codigo: "no_autenticado" });
  const declarado = Number(req.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > MAX_CUERPO) return reply(413, { codigo: "demasiado_largo" });
  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_CUERPO) return reply(413, { codigo: "demasiado_largo" });

  let cuerpo: unknown;
  try { cuerpo = JSON.parse(raw); } catch { return reply(400, { codigo: "invalido" }); }
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo)) return reply(400, { codigo: "invalido" });
  const { texto, firma } = cuerpo as Record<string, unknown>;
  if (typeof texto !== "string" || !texto.trim() || (firma !== undefined && typeof firma !== "string")) return reply(400, { codigo: "invalido" });
  if (texto.length > MAX_TEXTO || (typeof firma === "string" && firma.length > 200)) return reply(413, { codigo: "demasiado_largo" });

  const configuracion = configuracionElevenLabs();
  if (!configuracion) return reply(503, { codigo: "no_disponible" });

  const autorizado = typeof firma === "string" ? verificarFirmaRespuesta(user.id, texto, firma) : esTextoLocalAutorizado(texto);
  if (!autorizado) return reply(403, { codigo: "no_autorizado" });
  // El catálogo local es contenido fijo y revisado; el filtro protege las respuestas dinámicas del chat.
  if (typeof firma === "string" && contieneDatosSensibles(texto)) return reply(422, { codigo: "contenido_no_apto" });

  const locucion = recortarParaVoz(textoParaVoz(texto));
  const clave = createHash("sha256").update(`${configuracion.voiceId}|${configuracion.modelo}|${locucion}`).digest("hex");
  const enCache = leerCacheVoz(clave);

  const limite = await consumirVoz(user.id, enCache ? 0 : locucion.length);
  if (limite === "no_disponible") return reply(503, { codigo: "no_disponible" });
  if (limite === "mensual") return reply(503, { codigo: "cuota" });
  if (limite !== "ok") return reply(429, { codigo: "limite" });

  let audio = enCache;
  if (!audio) {
    try {
      audio = await sintetizarVoz(locucion, { configuracion, signal: req.signal });
    } catch (error) {
      const codigo = error instanceof ErrorElevenLabs ? error.codigo : "proveedor";
      if (codigo === "cuota" || codigo === "plan") return reply(503, { codigo: "cuota" });
      if (codigo === "sin_credenciales" || codigo === "credenciales_invalidas") return reply(503, { codigo: "no_disponible" });
      if (codigo === "limite_proveedor") return reply(429, { codigo: "limite" });
      return reply(502, { codigo: "proveedor" });
    }
    guardarCacheVoz(clave, audio);
  }
  return new NextResponse(audio, {
    status: 200,
    headers: { ...CABECERAS, "Content-Type": "audio/mpeg", "Content-Length": String(audio.byteLength), "X-Denti-Voz": enCache ? "cache" : "nueva" },
  });
}

import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { authorizeVisionDemoRequest } from "@/features/autorizacion/vision-demo-server";
import { consumeVisionExplanationLimit } from "@/features/autorizacion/vision-demo";
import { entradaIA, explicacionCoherente, hechosColor, INSTRUCCIONES_IA, textoRespaldo, type HechosColor } from "@/features/analisis/explicacion-color";

const MAX_BYTES = 16 * 1024, MAX_OUTPUT = 350;
const RECOMENDACION = "Si el cambio también se nota en persona o te preocupa, consúltalo con un odontólogo.";
const AVISO = "Observación educativa basada en una fotografía; no es un diagnóstico.";
const response = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
const template = (summary: string) => ({ summary, observations: [], recommendation: RECOMENDACION, disclaimer: AVISO, source: "template" });

/** Pide la explicación a OpenAI con hechos explícitos. Devuelve null si falla o si contradice el resultado. */
async function openAIText(apiKey: string, model: string, hechos: HechosColor): Promise<string | null> {
  try {
    const provider = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ model,
      instructions: INSTRUCCIONES_IA, input: JSON.stringify(entradaIA(hechos)), tools: [], store: false, max_output_tokens: 180 }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000) });
    if (!provider.ok) return null;
    const raw = await provider.text(); if (Buffer.byteLength(raw, "utf8") > 32 * 1024) return null;
    const body = JSON.parse(raw) as { output?: Array<{ content?: Array<{ type?: string; text?: string }> }> };
    const text = body.output?.flatMap(item => item.content ?? []).filter(item => item.type === "output_text").map(item => item.text ?? "").join("\n").trim();
    return text && text.length <= MAX_OUTPUT && explicacionCoherente(text, hechos) ? text : null;
  } catch { return null; }
}

export async function POST(request: NextRequest) {
  const access = await authorizeVisionDemoRequest(request.headers);
  if (!access.allowed) return response(access.status, { detail: access.code === "AUTH_REQUIRED" ? "Inicia sesión para usar esta demostración." : "Tu cuenta no está autorizada para esta demostración." });
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") return response(415, { detail: "La solicitud debe usar application/json." });
  const raw = await request.text(); if (Buffer.byteLength(raw, "utf8") > MAX_BYTES) return response(413, { detail: "La solicitud supera el límite permitido." });
  let parsed: unknown; try { parsed = JSON.parse(raw); } catch { return response(400, { detail: "La solicitud debe ser JSON válido." }); }
  // El análisis de posición (oral_analysis) se retiró: si un cliente antiguo lo envía, se ignora.
  const hechos = hechosColor(parsed); if (!hechos) return response(400, { detail: "El resumen técnico Smile no es válido." });
  const deterministic = textoRespaldo(hechos);
  const rate = await consumeVisionExplanationLimit(access.userId, process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN);
  if (!rate.allowed) return response(rate.status === 429 ? 429 : 200, rate.status === 429 ? { detail: "Alcanzaste el límite de explicaciones. Inténtalo más tarde." } : template(deterministic));
  const apiKey = process.env.OPENAI_API_KEY?.trim(), model = process.env.OPENAI_MODEL?.trim();
  if (!apiKey || !model) return response(200, template(deterministic));
  const summary = await openAIText(apiKey, model, hechos);
  return response(200, summary ? { summary, observations: [], recommendation: RECOMENDACION, disclaimer: AVISO, source: "openai" } : template(deterministic));
}

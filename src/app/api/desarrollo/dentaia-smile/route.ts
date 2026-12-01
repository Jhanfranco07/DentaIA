import "server-only";

import { NextRequest, NextResponse } from "next/server";
import { smileRuntime } from "@/features/analisis/smile-preview";
import { isSmileAnalysisResponse, isSmileResult } from "@/features/analisis/smile-contract";
import { leerSolicitudGuardado } from "@/features/analisis/smile-persistence";
import { activeSmileConsent, findSmileAnalysisByOperation, persistSmileAnalysis } from "@/features/analisis/smile-history-server";
import { authorizeVisionDemoRequest, consumeVisionAnalysisRequestLimit } from "@/features/autorizacion/vision-demo-server";
import { getAccessTokenFromRequest } from "@/lib/supabase/server-auth";

const MAX_BYTES = 8 * 1024 * 1024;
const ACCEPTED = new Set(["image/jpeg", "image/png", "image/webp"]);
type Mime = "image/jpeg" | "image/png" | "image/webp";

function failure(status: number, detail: string, code?: string) {
  return NextResponse.json({ detail, ...(code ? { code } : {}) }, { status, headers: { "Cache-Control": "no-store" } });
}

function rateFailure(retryAfter?: number) {
  return NextResponse.json(
    { detail: "Has alcanzado el limite temporal de analisis. Intentalo mas tarde." },
    { status: 429, headers: { "Cache-Control": "no-store", ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) } },
  );
}

export async function POST(request: NextRequest) {
  try {
    const access = await authorizeVisionDemoRequest(request.headers);
    if (!access.allowed) return failure(access.status, access.code === "AUTH_REQUIRED" ? "Inicia sesión para usar esta demostración." : "Tu cuenta no está autorizada para esta demostración.");

    // Guardado opcional: se resuelve antes del limitador para que un reintento no repita la inferencia.
    const save = leerSolicitudGuardado(request.headers);
    if ("invalida" in save) return failure(400, "La solicitud de guardado no es válida.", "SAVE_REQUEST_INVALID");
    let saveContext: { token: string; consentId: string; operationId: string } | null = null;
    if (save.guardar) {
      const token = getAccessTokenFromRequest(request);
      if (!token) return failure(401, "Inicia sesión para usar esta demostración.");
      const consent = await activeSmileConsent(token, access.userId).catch(() => undefined);
      if (consent === undefined) return failure(503, "No pudimos consultar tu autorización de guardado.", "SAVE_UNAVAILABLE");
      if (!consent) return failure(409, "Autoriza el guardado en Mis resultados para conservar este análisis.", "STORAGE_CONSENT_REQUIRED");
      const existing = await findSmileAnalysisByOperation(token, access.userId, save.operacion).catch(() => undefined);
      if (existing === undefined) return failure(503, "No pudimos consultar tu historial.", "SAVE_UNAVAILABLE");
      if (existing) {
        const stored = (existing.technical_result as { result?: unknown } | null)?.result;
        if (existing.deleted_at || !isSmileResult(stored)) return failure(409, "Esta evaluación ya fue retirada de tu historial.", "ANALYSIS_DELETED");
        return NextResponse.json({ result: stored, saved: { id: existing.id, analyzedAt: existing.analyzed_at, reused: true } },
          { headers: { "Cache-Control": "no-store" } });
      }
      saveContext = { token, consentId: consent.id, operationId: save.operacion };
    }

    const limit = await consumeVisionAnalysisRequestLimit(access.userId);
    if (!limit.allowed) return limit.status === 429 ? rateFailure(limit.retryAfter) : failure(503, "El analisis no esta disponible temporalmente.");
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return failure(422, "Selecciona una fotografía.");
    if (!ACCEPTED.has(file.type)) return failure(415, "Solo se admiten JPG, PNG o WebP.");
    if (!file.size || file.size > MAX_BYTES) return failure(413, "La fotografía está vacía o supera 8 MB.");

    const runtime = smileRuntime(process.env);
    if (!runtime.enabled) {
      return NextResponse.json({
        detail: "Smile V17 no está habilitado para este entorno.",
        code: "SMILE_PREVIEW_NOT_ENABLED",
        failed_checks: runtime.failedChecks,
      }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    const bytes = await file.arrayBuffer();
    const response = await fetch(runtime.target, {
      method: "POST",
      headers: {
        "Content-Type": file.type,
        ...(runtime.serviceSecret ? { "X-Dentaia-Smile-Secret": runtime.serviceSecret } : {}),
      },
      body: bytes,
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
    const body = await response.text();
    if (!saveContext || !response.ok) {
      return new NextResponse(body, {
        status: response.status,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    let payload: unknown;
    try { payload = JSON.parse(body); } catch { payload = null; }
    // Solo se guarda un resultado que cumple el contrato Smile; si no, se devuelve tal cual sin persistir.
    if (!isSmileAnalysisResponse(payload)) {
      return new NextResponse(body, { status: response.status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
    }
    try {
      const saved = await persistSmileAnalysis({
        accessToken: saveContext.token, userId: access.userId, consentId: saveContext.consentId,
        operationId: saveContext.operationId, original: { bytes, mime: file.type as Mime }, payload,
      });
      return NextResponse.json({ ...payload, saved }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      // El paciente conserva el resultado en pantalla aunque el guardado falle; puede reintentar.
      return NextResponse.json({ ...payload, saved: null, save_error: "SAVE_FAILED" }, { headers: { "Cache-Control": "no-store" } });
    }
  } catch (cause) {
    const timeout = cause instanceof DOMException && cause.name === "TimeoutError";
    return failure(timeout ? 504 : 503, timeout
      ? "El análisis superó el tiempo máximo de 60 segundos."
      : "No se pudo conectar con DentaIA Smile.");
  }
}

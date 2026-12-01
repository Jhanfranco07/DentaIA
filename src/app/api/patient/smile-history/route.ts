import "server-only";

import { authorizeVisionDemoRequest } from "@/features/autorizacion/vision-demo-server";
import { SMILE_STORAGE_CONSENT_VERSION } from "@/features/analisis/smile-persistence";
import {
  acceptSmileStorageConsent, activeSmileConsent, deleteSmileAnalysis, readMySmileHistory,
  revokeSmileAnalysisAccess, revokeSmileAnalysisConsent, shareSmileAnalysisWithClinicalGrant,
} from "@/features/analisis/smile-history-server";
import { getAccessTokenFromRequest } from "@/lib/supabase/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY = 4096;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const fail = (status: number, code: string) => json({ code }, status);

async function identify(request: Request): Promise<{ ok: false; error: Response } | { ok: true; token: string; userId: string }> {
  if (new URL(request.url).search) return { ok: false, error: fail(400, "INVALID_REQUEST") };
  const access = await authorizeVisionDemoRequest(request.headers);
  if (!access.allowed) return { ok: false, error: fail(access.status, access.code) };
  const token = getAccessTokenFromRequest(request);
  if (!token) return { ok: false, error: fail(401, "AUTH_REQUIRED") };
  return { ok: true, token, userId: access.userId };
}

const exact = (body: Record<string, unknown>, keys: string[]) =>
  Object.keys(body).length === keys.length && keys.every(key => Object.hasOwn(body, key));
const uuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** Lectura de Mis resultados: datos ya guardados, sin volver a ejecutar modelos ni APIs externas. */
export async function GET(request: Request): Promise<Response> {
  const who = await identify(request);
  if (!who.ok) return who.error;
  try {
    return json(await readMySmileHistory(who.token, who.userId));
  } catch {
    return fail(503, "HISTORY_UNAVAILABLE");
  }
}

export async function POST(request: Request): Promise<Response> {
  const who = await identify(request);
  if (!who.ok) return who.error;
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return fail(413, "INVALID_REQUEST");
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail(400, "INVALID_REQUEST");
    body = parsed as Record<string, unknown>;
  } catch {
    return fail(400, "INVALID_REQUEST");
  }
  const { action } = body;
  try {
    if (action === "consent_accept") {
      if (!exact(body, ["action", "version", "accepted"]) || body.version !== SMILE_STORAGE_CONSENT_VERSION || body.accepted !== true) {
        return fail(400, "INVALID_REQUEST");
      }
      // Idempotente: un consentimiento vigente se conserva.
      const current = await activeSmileConsent(who.token, who.userId);
      if (!current) await acceptSmileStorageConsent(who.token, SMILE_STORAGE_CONSENT_VERSION);
      return json({ ok: true });
    }
    if (action === "consent_revoke") {
      if (!exact(body, ["action"])) return fail(400, "INVALID_REQUEST");
      const current = await activeSmileConsent(who.token, who.userId);
      if (current) await revokeSmileAnalysisConsent(who.token, current.id);
      return json({ ok: true });
    }
    if (action === "delete") {
      if (!exact(body, ["action", "analysisId"]) || !uuid(body.analysisId)) return fail(400, "INVALID_REQUEST");
      return json({ ok: true, ...(await deleteSmileAnalysis(who.token, body.analysisId.toLowerCase())) });
    }
    if (action === "share") {
      if (!exact(body, ["action", "analysisId", "clinicalGrantId", "accepted"]) || body.accepted !== true
        || !uuid(body.analysisId) || !uuid(body.clinicalGrantId)) return fail(400, "INVALID_REQUEST");
      const id = await shareSmileAnalysisWithClinicalGrant(who.token, body.analysisId.toLowerCase(), body.clinicalGrantId.toLowerCase());
      return json({ ok: true, id });
    }
    if (action === "unshare") {
      if (!exact(body, ["action", "grantId"]) || !uuid(body.grantId)) return fail(400, "INVALID_REQUEST");
      await revokeSmileAnalysisAccess(who.token, body.grantId.toLowerCase());
      return json({ ok: true });
    }
    return fail(400, "INVALID_REQUEST");
  } catch (cause) {
    const forbidden = cause instanceof Error && /FORBIDDEN/.test(cause.message);
    return fail(forbidden ? 403 : 503, forbidden ? "ACCESS_DENIED" : "HISTORY_UNAVAILABLE");
  }
}

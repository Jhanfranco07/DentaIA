import "server-only";

import { randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createUserScopedSupabaseClient } from "@/lib/supabase/request.server";
import type { Tables } from "@/lib/supabase/database.types";
import type { SmileAnalysisResponse } from "./smile-contract";
import {
  bytesOverlay, estadoPersistido, proyectarHistorial, resultadoTecnico, rutasAnalisis, versionMotor,
  type EvaluacionGuardada,
} from "./smile-persistence";

export type SmileAnalysisHistory = Tables<"smile_analyses">;
export type SmileAccessGrant = Tables<"smile_analysis_access_grants">;

const BUCKET = "smile-analysis-private";
const HISTORY_COLUMNS = "id,analyzed_at,status,engine_version,technical_result,original_object_path,overlay_object_path,deleted_at";

/** Server-only adapter; RLS restricts reads to the patient or an active grant. */
export async function listMySmileAnalyses(accessToken: string) {
  const { data, error } = await createUserScopedSupabaseClient(accessToken)
    .from("smile_analyses")
    .select("*")
    .is("deleted_at", null)
    .order("analyzed_at", { ascending: false });
  if (error) throw new Error("No se pudo consultar el historial Smile.", { cause: error });
  return data;
}

/** Historial del propio paciente con sus alcances vigentes. Nunca vuelve a ejecutar la inferencia. */
export async function readMySmileHistory(accessToken: string, userId: string) {
  const client = createUserScopedSupabaseClient(accessToken);
  const [analyses, grants, consent] = await Promise.all([
    client.from("smile_analyses").select(HISTORY_COLUMNS).eq("patient_id", userId).is("deleted_at", null)
      .order("analyzed_at", { ascending: false }).order("id", { ascending: false }).limit(50),
    client.from("smile_analysis_access_grants").select("id,analysis_id,professional_id,expires_at,revoked_at")
      .eq("patient_id", userId).is("revoked_at", null),
    activeSmileConsent(accessToken, userId),
  ]);
  if (analyses.error || grants.error) throw new Error("No se pudo consultar el historial Smile.");
  return { consent, analyses: proyectarHistorial(analyses.data ?? [], grants.data ?? []) satisfies EvaluacionGuardada[] };
}

export async function activeSmileConsent(accessToken: string, userId: string) {
  const { data, error } = await createUserScopedSupabaseClient(accessToken)
    .from("smile_analysis_consents").select("id,consent_version,accepted_at")
    .eq("patient_id", userId).is("revoked_at", null).maybeSingle();
  if (error) throw new Error("No se pudo consultar el consentimiento Smile.", { cause: error });
  return data ? { id: data.id, version: data.consent_version, acceptedAt: data.accepted_at } : null;
}

export async function acceptSmileStorageConsent(accessToken: string, consentVersion: string) {
  const version = consentVersion.trim();
  if (!version || version.length > 80) throw new Error("Versión de consentimiento no válida.");
  const { data, error } = await createUserScopedSupabaseClient(accessToken)
    .from("smile_analysis_consents")
    .insert({ consent_version: version })
    .select("*")
    .single();
  if (error) throw new Error("No se pudo registrar el consentimiento Smile.", { cause: error });
  return data;
}

export async function revokeSmileAnalysisConsent(accessToken: string, consentId: string) {
  const { error } = await createUserScopedSupabaseClient(accessToken)
    .rpc("revoke_smile_analysis_consent", { p_consent_id: consentId });
  if (error) throw new Error("No se pudo revocar el consentimiento Smile.", { cause: error });
}

export async function grantSmileAnalysisAccess(
  accessToken: string,
  analysisId: string,
  professionalId: string,
  expiresAt: string,
) {
  const { data, error } = await createUserScopedSupabaseClient(accessToken).rpc("grant_smile_analysis_access", {
    p_analysis_id: analysisId,
    p_professional_id: professionalId,
    p_expires_at: expiresAt,
  });
  if (error) throw new Error("No se pudo conceder el acceso al análisis.", { cause: error });
  if (typeof data !== "string") throw new Error("La respuesta al conceder acceso Smile no es válida.");
  return data;
}

/** Comparte sobre una concesión clínica DI-36 vigente del paciente; la base deriva el profesional. */
export async function shareSmileAnalysisWithClinicalGrant(accessToken: string, analysisId: string, clinicalGrantId: string) {
  const { data, error } = await createUserScopedSupabaseClient(accessToken).rpc("share_smile_analysis_with_clinical_grant", {
    p_analysis_id: analysisId,
    p_clinical_grant_id: clinicalGrantId,
  });
  if (error || typeof data !== "string") throw new Error("SMILE_SHARE_FORBIDDEN");
  return data;
}

export async function revokeSmileAnalysisAccess(accessToken: string, grantId: string) {
  const { error } = await createUserScopedSupabaseClient(accessToken)
    .rpc("revoke_smile_analysis_access", { p_grant_id: grantId });
  if (error) throw new Error("No se pudo revocar el acceso al análisis.", { cause: error });
}

/** Retira la evaluación (marca sin datos) y borra sus objetos con el JWT del propio paciente. */
export async function deleteSmileAnalysis(accessToken: string, analysisId: string) {
  const client = createUserScopedSupabaseClient(accessToken);
  const { data, error } = await client.rpc("delete_smile_analysis", { p_analysis_id: analysisId });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("SMILE_DELETE_FORBIDDEN");
  const paths = [data.original, data.overlay].filter((path): path is string => typeof path === "string");
  if (paths.length) {
    const removed = await client.storage.from(BUCKET).remove(paths);
    if (removed.error) return { deleted: true, objectsRemoved: false } as const;
  }
  return { deleted: true, objectsRemoved: true } as const;
}

type Guardado = { id: string; analyzedAt: string; reused: boolean };

/** Lectura idempotente: misma clave de operación del mismo paciente. */
export async function findSmileAnalysisByOperation(accessToken: string, userId: string, operationId: string) {
  const { data, error } = await createUserScopedSupabaseClient(accessToken)
    .from("smile_analyses").select(HISTORY_COLUMNS)
    .eq("patient_id", userId).eq("operation_id", operationId).maybeSingle();
  if (error) throw new Error("SMILE_HISTORY_UNAVAILABLE", { cause: error });
  return data;
}

/**
 * Persiste un resultado que el servidor acaba de recibir de Smile V17 en la misma petición.
 * El cliente nunca envía el resultado a guardar: así no puede almacenar evaluaciones fabricadas.
 * Storage usa el JWT del paciente (política con consentimiento vigente); la fila usa service_role
 * porque `smile_analyses` no concede INSERT a `authenticated`, con titular y consentimiento ya verificados.
 */
export async function persistSmileAnalysis(input: {
  accessToken: string;
  userId: string;
  consentId: string;
  operationId: string;
  original: { bytes: ArrayBuffer; mime: "image/jpeg" | "image/png" | "image/webp" };
  payload: SmileAnalysisResponse;
}): Promise<Guardado> {
  const { accessToken, userId, consentId, operationId, original, payload } = input;
  const analysisId = randomUUID();
  const paths = rutasAnalisis(userId, analysisId, original.mime);
  const storage = createUserScopedSupabaseClient(accessToken).storage.from(BUCKET);
  const uploaded: string[] = [];
  const cleanup = async () => { if (uploaded.length) await storage.remove(uploaded).catch(() => undefined); };
  try {
    const originalUpload = await storage.upload(paths.original, original.bytes, { contentType: original.mime, upsert: false });
    if (originalUpload.error) throw new Error("SMILE_STORAGE_REJECTED");
    uploaded.push(paths.original);
    const overlay = bytesOverlay(payload.overlay_url);
    if (overlay) {
      const overlayUpload = await storage.upload(paths.overlay, overlay, { contentType: "image/png", upsert: false });
      if (!overlayUpload.error) uploaded.push(paths.overlay);
    }
    const inserted = await getSupabaseAdmin().from("smile_analyses").insert({
      id: analysisId,
      patient_id: userId,
      consent_id: consentId,
      operation_id: operationId,
      engine_version: versionMotor(payload.result),
      status: estadoPersistido(payload.result),
      technical_result: resultadoTecnico(payload),
      original_object_path: paths.original,
      overlay_object_path: uploaded.includes(paths.overlay) ? paths.overlay : null,
      original_mime_type: original.mime,
      original_size_bytes: original.bytes.byteLength,
    }).select("id,analyzed_at").single();
    if (inserted.error) {
      await cleanup();
      // Reintento concurrente con la misma operación: se devuelve la fila ganadora.
      if (inserted.error.code === "23505") {
        const existing = await findSmileAnalysisByOperation(accessToken, userId, operationId);
        if (existing) return { id: existing.id, analyzedAt: existing.analyzed_at, reused: true };
      }
      throw new Error("SMILE_PERSISTENCE_REJECTED");
    }
    return { id: inserted.data.id, analyzedAt: inserted.data.analyzed_at, reused: false };
  } catch (cause) {
    await cleanup();
    throw cause;
  }
}

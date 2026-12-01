import { beforeEach, describe, expect, it, vi } from "vitest";

const USER = "11111111-1111-4111-8111-111111111111";
const ANALYSIS = "22222222-2222-4222-8222-222222222222";
const GRANT = "55555555-5555-4555-8555-555555555555";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(), read: vi.fn(), consent: vi.fn(), accept: vi.fn(), revoke: vi.fn(),
  remove: vi.fn(), share: vi.fn(), unshare: vi.fn(),
}));
vi.mock("@/features/autorizacion/vision-demo-server", () => ({ authorizeVisionDemoRequest: mocks.authorize }));
vi.mock("@/features/analisis/smile-history-server", () => ({
  readMySmileHistory: mocks.read, activeSmileConsent: mocks.consent, acceptSmileStorageConsent: mocks.accept,
  revokeSmileAnalysisConsent: mocks.revoke, deleteSmileAnalysis: mocks.remove,
  shareSmileAnalysisWithClinicalGrant: mocks.share, revokeSmileAnalysisAccess: mocks.unshare,
}));
vi.mock("@/lib/supabase/server-auth", () => ({
  getAccessTokenFromRequest: (request: Request) => /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? null,
}));

import { GET, POST } from "./route";

const url = "http://localhost/api/patient/smile-history";
const post = (body: unknown, target = url) => POST(new Request(target, {
  method: "POST", headers: { Authorization: "Bearer token", "Content-Type": "application/json" }, body: JSON.stringify(body),
}));

beforeEach(() => {
  Object.values(mocks).forEach(mock => mock.mockReset());
  mocks.authorize.mockResolvedValue({ allowed: true, userId: USER });
  mocks.read.mockResolvedValue({ consent: null, analyses: [] });
  mocks.consent.mockResolvedValue(null);
  mocks.share.mockResolvedValue("g1");
  mocks.remove.mockResolvedValue({ deleted: true, objectsRemoved: true });
});

describe("/api/patient/smile-history", () => {
  it("GET lee el historial guardado del titular con respuestas privadas", async () => {
    const response = await GET(new Request(url, { headers: { Authorization: "Bearer token" } }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.read).toHaveBeenCalledWith("token", USER);
  });

  it("exige sesión autorizada y rechaza parámetros en la URL", async () => {
    mocks.authorize.mockResolvedValueOnce({ allowed: false, status: 401, code: "AUTH_REQUIRED" });
    expect((await GET(new Request(url))).status).toBe(401);
    expect((await GET(new Request(url + "?patient=otro", { headers: { Authorization: "Bearer token" } }))).status).toBe(400);
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("el consentimiento exige versión y aceptación explícitas y es idempotente", async () => {
    expect((await post({ action: "consent_accept", version: "otra", accepted: true })).status).toBe(400);
    expect((await post({ action: "consent_accept", version: "smile-storage.v1" })).status).toBe(400);
    expect((await post({ action: "consent_accept", version: "smile-storage.v1", accepted: true })).status).toBe(200);
    expect(mocks.accept).toHaveBeenCalledTimes(1);
    mocks.consent.mockResolvedValue({ id: "c1" });
    await post({ action: "consent_accept", version: "smile-storage.v1", accepted: true });
    expect(mocks.accept).toHaveBeenCalledTimes(1);
    await post({ action: "consent_revoke" });
    expect(mocks.revoke).toHaveBeenCalledWith("token", "c1");
  });

  it("compartir exige aceptación, identificadores válidos y ningún campo adicional", async () => {
    expect((await post({ action: "share", analysisId: ANALYSIS, clinicalGrantId: GRANT })).status).toBe(400);
    expect((await post({ action: "share", analysisId: ANALYSIS, clinicalGrantId: "x", accepted: true })).status).toBe(400);
    expect((await post({ action: "share", analysisId: ANALYSIS, clinicalGrantId: GRANT, accepted: true, professionalId: GRANT })).status).toBe(400);
    expect((await post({ action: "share", analysisId: ANALYSIS, clinicalGrantId: GRANT, accepted: true })).status).toBe(200);
    expect(mocks.share).toHaveBeenCalledWith("token", ANALYSIS, GRANT);
  });

  it("traduce una denegación de la base a 403 sin detalles internos", async () => {
    mocks.share.mockRejectedValue(new Error("SMILE_SHARE_FORBIDDEN"));
    const response = await post({ action: "share", analysisId: ANALYSIS, clinicalGrantId: GRANT, accepted: true });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: "ACCESS_DENIED" });
  });

  it("borrar y retirar accesos validan el identificador", async () => {
    expect((await post({ action: "delete", analysisId: "../x" })).status).toBe(400);
    expect((await post({ action: "delete", analysisId: ANALYSIS })).status).toBe(200);
    expect(mocks.remove).toHaveBeenCalledWith("token", ANALYSIS);
    expect((await post({ action: "unshare", grantId: GRANT })).status).toBe(200);
    expect((await post({ action: "otra" })).status).toBe(400);
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const USER = "11111111-1111-4111-8111-111111111111";
const OPERATION = "33333333-3333-4333-8333-333333333333";
const CONSENT = "44444444-4444-4444-8444-444444444444";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(), limit: vi.fn(), consent: vi.fn(), find: vi.fn(), persist: vi.fn(),
}));
vi.mock("@/features/autorizacion/vision-demo-server", () => ({
  authorizeVisionDemoRequest: mocks.authorize, consumeVisionAnalysisRequestLimit: mocks.limit,
}));
vi.mock("@/features/analisis/smile-history-server", () => ({
  activeSmileConsent: mocks.consent, findSmileAnalysisByOperation: mocks.find, persistSmileAnalysis: mocks.persist,
}));
vi.mock("@/lib/supabase/server-auth", () => ({
  getAccessTokenFromRequest: (request: Request) => /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? null,
}));

import { POST } from "./route";

const region = { region_id: 1, label: "tooth", evaluable: true, reason: null, valid_pixels: 100, valid_fraction: .8, b_median: 20,
  level: "Leve", delta_l_halves: 1, delta_b_halves: 1, illumination_warning: false, partial: false, zone_fraction: 0, zone_level: null };
const result = { status: "evaluable", model: "teeth-4coz7/1", image_width: 800, image_height: 500, inference_ms: 20, analysis_ms: 4,
  thresholds: { b: 1 }, detected_regions: 1, evaluable_regions: 1, lighting_quality: "adequate", regions: [region], warnings: [], limitations: ["Orientativo"] };
const JPG = readFileSync(path.join(__dirname, "../../../../features/multimodelo/fixtures/sintetica-arcadas.jpg"));

function request(headers: Record<string, string> = {}) {
  const form = new FormData();
  form.set("file", new File([JPG], "foto.jpg", { type: "image/jpeg" }));
  return new NextRequest("http://localhost/api/desarrollo/dentaia-smile", { method: "POST", body: form, headers: { Authorization: "Bearer token", ...headers } });
}
const save = { "x-dentaia-guardar": "1", "x-dentaia-operacion": OPERATION };
const upstream = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("DENTAIA_SMILE_API_URL", "http://127.0.0.1:7862/analyze");
  vi.stubGlobal("fetch", upstream);
  upstream.mockReset().mockResolvedValue(new Response(JSON.stringify({ result }), { status: 200 }));
  mocks.authorize.mockReset().mockResolvedValue({ allowed: true, userId: USER });
  mocks.limit.mockReset().mockResolvedValue({ allowed: true });
  mocks.consent.mockReset().mockResolvedValue({ id: CONSENT, version: "smile-storage.v1", acceptedAt: "2026-12-01T00:00:00Z" });
  mocks.find.mockReset().mockResolvedValue(null);
  mocks.persist.mockReset().mockResolvedValue({ id: "a1", analyzedAt: "2026-12-01T10:00:00Z", reused: false });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("POST /api/desarrollo/dentaia-smile · persistencia", () => {
  it("sin guardado mantiene el análisis temporal y no toca el historial", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result });
    expect(mocks.consent).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it("guarda el resultado recibido del modelo en la misma petición", async () => {
    const response = await POST(request(save));
    const body = await response.json();
    expect(body.saved).toEqual({ id: "a1", analyzedAt: "2026-12-01T10:00:00Z", reused: false });
    expect(mocks.persist).toHaveBeenCalledTimes(1);
    const input = mocks.persist.mock.calls[0][0];
    expect(input).toMatchObject({ accessToken: "token", userId: USER, consentId: CONSENT, operationId: OPERATION, payload: { result } });
    expect(input.original.mime).toBe("image/jpeg");
    expect(input.original.bytes.byteLength).toBe(JPG.byteLength);
  });

  it("un reintento con la misma operación devuelve lo guardado sin límite ni inferencia", async () => {
    mocks.find.mockResolvedValue({ id: "a1", analyzed_at: "2026-12-01T10:00:00Z", deleted_at: null, technical_result: { result } });
    const response = await POST(request(save));
    expect(await response.json()).toEqual({ result, saved: { id: "a1", analyzedAt: "2026-12-01T10:00:00Z", reused: true } });
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it("no reactiva una evaluación retirada", async () => {
    mocks.find.mockResolvedValue({ id: "a1", analyzed_at: "2026-12-01T10:00:00Z", deleted_at: "2026-12-01T11:00:00Z", technical_result: {} });
    const response = await POST(request(save));
    expect(response.status).toBe(409);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("sin consentimiento de almacenamiento responde 409 antes de gastar el límite", async () => {
    mocks.consent.mockResolvedValue(null);
    const response = await POST(request(save));
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("STORAGE_CONSENT_REQUIRED");
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("rechaza una solicitud de guardado malformada", async () => {
    const response = await POST(request({ "x-dentaia-guardar": "1", "x-dentaia-operacion": "x" }));
    expect(response.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("no guarda una respuesta que no cumple el contrato Smile", async () => {
    upstream.mockResolvedValue(new Response(JSON.stringify({ result: { status: "diagnostico" } }), { status: 200 }));
    const response = await POST(request(save));
    expect(response.status).toBe(200);
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it("si la persistencia falla devuelve el análisis e informa el fallo", async () => {
    mocks.persist.mockRejectedValue(new Error("SMILE_STORAGE_REJECTED"));
    const body = await (await POST(request(save))).json();
    expect(body).toMatchObject({ result, saved: null, save_error: "SAVE_FAILED" });
  });

  it("una cuenta no autorizada no llega al historial", async () => {
    mocks.authorize.mockResolvedValue({ allowed: false, status: 403, code: "ACCESS_DENIED" });
    expect((await POST(request(save))).status).toBe(403);
    expect(mocks.consent).not.toHaveBeenCalled();
  });
});

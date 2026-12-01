import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), claims: vi.fn(), rpc: vi.fn(), client: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ crearClienteIdentidadServidor: () => ({ auth: { getUser: mocks.user, getClaims: mocks.claims } }) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.client }));
import { GET, POST } from "./route";

const ID = "71000000-0000-4000-8000-000000000001";
const url = "https://dentaia.example/api/administracion/profesionales";
const request = (body: unknown, headers: Record<string, string> = {}) => new Request(url, {
  method: "POST", headers: { Authorization: "Bearer signed-test-token", "Content-Type": "application/json", "Idempotency-Key": ID, ...headers }, body: JSON.stringify(body),
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("VERCEL", ""); vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("DENTAIA_ADMIN_WORKFLOWS_ENABLED", "true");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-publishable");
  mocks.user.mockResolvedValue({ data: { user: { id: ID, aud: "authenticated", is_anonymous: false, confirmed_at: "2026-01-01",
    app_metadata: { dentaia: { version: 1, estado: "activo", roles: ["superusuario"] } }, factors: [{ status: "verified" }] } }, error: null });
  mocks.claims.mockResolvedValue({ data: { claims: { sub: ID, role: "authenticated", aal: "aal2", session_id: ID, exp: Date.now()/1000+3600 } }, error: null });
  mocks.rpc.mockReturnValue({ retry: () => Promise.resolve({ data: { ok: true, status: 200, codigo: "OK" }, error: null }) });
  mocks.client.mockReturnValue({ rpc: mocks.rpc });
});
afterEach(() => vi.unstubAllEnvs());

it("sin sesión, rol o MFA no consulta el RPC", async () => {
  expect((await GET(new Request(url))).status).toBe(401);
  mocks.claims.mockResolvedValueOnce({ data: { claims: { sub: ID, role: "authenticated", aal: "aal1", session_id: ID, exp: Date.now()/1000+3600 } } });
  expect((await POST(request({ operacion: "desactivar", professionalId: ID }))).status).toBe(403);
  mocks.user.mockResolvedValueOnce({ data: { user: { id: ID, aud: "authenticated", confirmed_at: "2026-01-01", app_metadata: { dentaia: { version: 1, estado: "activo", roles: ["paciente"] } } } } });
  expect((await GET(new Request(url, { headers: { Authorization: "Bearer signed-test-token" } }))).status).toBe(403);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("rechaza campos, tipos, UUID, solicitudes cruzadas y claves inválidas", async () => {
  for (const body of [
    { operacion: "habilitar", professionalId: ID, admin: true },
    { operacion: "verificar", professionalId: ID, decision: null },
    { operacion: "habilitar", professionalId: "-".repeat(36) },
    { operacion: "habilitar", professionalId: ID, clinicId: "no" },
    { operacion: "otra", professionalId: ID },
  ]) expect((await POST(request(body))).status).toBe(400);
  expect((await POST(request({ operacion: "desactivar", professionalId: ID }, { Origin: "https://other.example" }))).status).toBe(400);
  expect((await POST(request({ operacion: "desactivar", professionalId: ID }, { "Idempotency-Key": "no" }))).status).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("escrituras requieren opt-in; las lecturas y respuestas son privadas", async () => {
  vi.stubEnv("DENTAIA_ADMIN_WORKFLOWS_ENABLED", "false");
  expect((await POST(request({ operacion: "desactivar", professionalId: ID }))).status).toBe(503);
  const response = await GET(new Request(url, { headers: { Authorization: "Bearer signed-test-token" } }));
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
  expect(mocks.rpc).toHaveBeenCalledWith("dentaia_manage_professionals_v1", { p_request_id: null, p_operation: "listar", p_args: {} });
});

it("transporta la operación con la identidad y clave de solicitud verificadas", async () => {
  const response = await POST(request({ operacion: "verificar", professionalId: ID, decision: "approved", referencia: "COP revisado", motivo: "Identidad revisada" }));
  expect(response.status).toBe(200);
  expect(mocks.rpc).toHaveBeenCalledWith("dentaia_manage_professionals_v1", { p_request_id: ID, p_operation: "verificar",
    p_args: { professionalId: ID, decision: "approved", referencia: "COP revisado", motivo: "Identidad revisada" } });
  expect(mocks.client.mock.calls[0][2].global.headers.Authorization).toBe("Bearer signed-test-token");
});

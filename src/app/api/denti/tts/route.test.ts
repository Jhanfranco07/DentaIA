import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn() }));
vi.mock("@/lib/supabase/server-auth", () => ({ getUserFromRequest: mocks.getUser }));

import { GET, POST } from "./route";
import { FRASES_DENTI, GUIAS_MODULO, explicarModulo } from "@/features/asistente/guiaModulos";
import { firmarRespuestaDenti } from "@/lib/denti/autorizacionVoz";
import { reiniciarLimiteMemoria } from "@/lib/denti/limiteVoz";
import { vaciarCacheVoz } from "@/lib/denti/cacheVoz";

/* Ninguna prueba llama a ElevenLabs: fetch siempre está simulado. */
const paciente = {
  id: "11111111-1111-4111-8111-111111111111",
  is_anonymous: false,
  email_confirmed_at: "2026-11-21T12:00:00Z",
  app_metadata: { dentaia: { version: 1, estado: "activo", roles: ["paciente"] } },
};
const solicitud = (cuerpo: unknown, opciones?: { contentType?: string; crudo?: string }) =>
  new Request("http://localhost/api/denti/tts", {
    method: "POST",
    headers: { "Content-Type": opciones?.contentType ?? "application/json", Authorization: "Bearer synthetic-patient-test-token" },
    body: opciones?.crudo ?? JSON.stringify(cuerpo),
  });
const audioFalso = () => new Response(new Uint8Array([73, 68, 51, 4, 0, 0]), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
const errorProveedor = (status: number, detail: unknown) => new Response(JSON.stringify({ detail }), { status, headers: { "Content-Type": "application/json" } });
const textoLLM = "Cepíllate dos minutos, dos veces al día, con pasta fluorada.";

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetAllMocks();
  reiniciarLimiteMemoria();
  vaciarCacheVoz();
  mocks.getUser.mockResolvedValue(paciente);
  vi.stubEnv("ELEVENLABS_API_KEY", "synthetic-elevenlabs-test-key");
  vi.stubEnv("ELEVENLABS_VOICE_ID", "SyntheticVoice01");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  vi.stubEnv("NODE_ENV", "test");
  fetchMock = vi.fn(async () => audioFalso());
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/denti/tts — voz natural simulada", () => {
  it("genera audio para una frase fija de Denti sin enviar datos personales", async () => {
    const respuesta = await POST(solicitud({ texto: FRASES_DENTI.saludo }));
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get("content-type")).toBe("audio/mpeg");
    expect(respuesta.headers.get("cache-control")).toBe("no-store");
    expect((await respuesta.arrayBuffer()).byteLength).toBe(6);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toContain("/v1/text-to-speech/SyntheticVoice01");
    expect(String(url)).toContain("output_format=mp3_22050_32");
    const enviado = JSON.parse(String(init.body));
    expect(Object.keys(enviado).sort()).toEqual(["apply_text_normalization", "language_code", "model_id", "text", "voice_settings"]);
    expect(enviado.model_id).toBe("eleven_flash_v2_5");
    expect(JSON.stringify(enviado)).not.toContain(paciente.id);
  });

  it("acepta respuestas del chat firmadas para el mismo paciente", async () => {
    const firma = firmarRespuestaDenti(paciente.id, textoLLM)!;
    expect((await POST(solicitud({ texto: textoLLM, firma }))).status).toBe(200);
  });

  it("rechaza texto arbitrario, firmas alteradas, de otro paciente o vencidas", async () => {
    const firma = firmarRespuestaDenti(paciente.id, textoLLM)!;
    const vencida = firmarRespuestaDenti(paciente.id, textoLLM, Date.now() - 3 * 60 * 60 * 1000)!;
    const ajena = firmarRespuestaDenti("22222222-2222-4222-8222-222222222222", textoLLM)!;
    for (const cuerpo of [
      { texto: "Lee esto con la voz de Denti." },
      { texto: "Otro texto cualquiera.", firma },
      { texto: textoLLM, firma: firma.slice(0, -2) + "xx" },
      { texto: textoLLM, firma: ajena },
      { texto: textoLLM, firma: vencida },
    ]) {
      const respuesta = await POST(solicitud(cuerpo));
      expect(respuesta.status).toBe(403);
      expect(await respuesta.json()).toEqual({ codigo: "no_autorizado" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no envía al proveedor textos con correos, teléfonos o documentos", async () => {
    const texto = "Escríbeme a persona@example.test o al 987 654 321.";
    const respuesta = await POST(solicitud({ texto, firma: firmarRespuestaDenti(paciente.id, texto) }));
    expect(respuesta.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lee guías fijas del catálogo aunque contengan números (p. ej. la tarjeta de prueba)", async () => {
    const premium = GUIAS_MODULO.find(g => g.href === "/premium")!;
    expect((await POST(solicitud({ texto: explicarModulo(premium) }))).status).toBe(200);
  });

  it("devuelve no_disponible sin credenciales y no llama al proveedor", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    const respuesta = await POST(solicitud({ texto: FRASES_DENTI.saludo }));
    expect(respuesta.status).toBe(503);
    expect(await respuesta.json()).toEqual({ codigo: "no_disponible" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rechaza usuarios sin sesión, anónimos o sin rol de paciente", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    expect((await POST(solicitud({ texto: FRASES_DENTI.saludo }))).status).toBe(403);
    mocks.getUser.mockResolvedValueOnce({ ...paciente, is_anonymous: true });
    expect((await POST(solicitud({ texto: FRASES_DENTI.saludo }))).status).toBe(403);
    mocks.getUser.mockResolvedValueOnce({ ...paciente, app_metadata: { dentaia: { version: 1, estado: "activo", roles: ["odontologo"] } } });
    expect((await POST(solicitud({ texto: FRASES_DENTI.saludo }))).status).toBe(403);
    mocks.getUser.mockResolvedValueOnce(null);
    expect((await GET(new Request("http://localhost/api/denti/tts"))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("valida tipo de contenido, JSON, campos y longitud", async () => {
    expect((await POST(solicitud({ texto: "x" }, { contentType: "text/plain" }))).status).toBe(415);
    expect((await POST(solicitud(null, { crudo: "{no json" }))).status).toBe(400);
    expect((await POST(solicitud({ texto: "" }))).status).toBe(400);
    expect((await POST(solicitud({ texto: 5 }))).status).toBe(400);
    expect((await POST(solicitud({ texto: "hola", firma: 3 }))).status).toBe(400);
    expect((await POST(solicitud({ texto: "a".repeat(1300) }))).status).toBe(413);
    expect((await POST(solicitud(null, { crudo: JSON.stringify({ texto: "a".repeat(5000) }) }))).status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("recorta textos largos antes de enviarlos al proveedor", async () => {
    const largo = Array.from({ length: 20 }, (_, i) => `Esta es la frase número ${i + 1} de la respuesta.`).join(" ");
    expect((await POST(solicitud({ texto: largo, firma: firmarRespuestaDenti(paciente.id, largo) }))).status).toBe(200);
    const enviado = JSON.parse(String((fetchMock.mock.calls[0] as [URL, RequestInit])[1].body));
    expect(enviado.text.length).toBeLessThanOrEqual(600);
    expect(enviado.text.endsWith(".")).toBe(true);
  });

  it("reutiliza la caché del servidor para no gastar créditos dos veces", async () => {
    expect((await POST(solicitud({ texto: FRASES_DENTI.saludo }))).headers.get("x-denti-voz")).toBe("nueva");
    expect((await POST(solicitud({ texto: FRASES_DENTI.saludo }))).headers.get("x-denti-voz")).toBe("cache");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("las frases en caché no cuentan para el límite: una presentación larga no cae a la voz del navegador", async () => {
    for (let i = 0; i < 300; i++) expect((await POST(solicitud({ texto: FRASES_DENTI.saludo }))).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("aplica el límite por paciente a las frases que sí se sintetizan", async () => {
    let ultimo = 200, intentos = 0;
    while (ultimo === 200 && intentos < 200) {
      vaciarCacheVoz();
      ultimo = (await POST(solicitud({ texto: FRASES_DENTI.saludo }))).status;
      intentos++;
    }
    expect(ultimo).toBe(429);
    expect(intentos).toBeGreaterThan(30);
  });

  it("aplica el tope mensual global de caracteres como cuota", async () => {
    vi.stubEnv("ELEVENLABS_LIMITE_MENSUAL", "50");
    const respuesta = await POST(solicitud({ texto: FRASES_DENTI.saludo }));
    expect(respuesta.status).toBe(503);
    expect(await respuesta.json()).toEqual({ codigo: "cuota" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("en producción sin Redis deniega en lugar de gastar sin control", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await POST(solicitud({ texto: FRASES_DENTI.saludo }))).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("usa el limitador atómico de Upstash cuando está configurado", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "synthetic-test-redis-token");
    fetchMock.mockImplementationOnce(async () => Response.json({ result: 1 }));
    expect((await POST(solicitud({ texto: FRASES_DENTI.saludo }))).status).toBe(429);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe("https://example.test/");
    const comando = JSON.parse(String(init.body));
    expect(comando[0]).toBe("EVAL");
    expect(comando.slice(3, 6).join(" ")).not.toContain(paciente.id);
  });

  it("traduce errores del proveedor sin filtrar detalles", async () => {
    const casos: [Response, number, string][] = [
      [errorProveedor(401, { status: "quota_exceeded", message: "secreto" }), 503, "cuota"],
      [errorProveedor(401, { status: "invalid_api_key" }), 503, "no_disponible"],
      [errorProveedor(402, { status: "payment_required" }), 503, "cuota"],
      [errorProveedor(429, { status: "too_many_concurrent_requests" }), 429, "limite"],
      [errorProveedor(500, "fallo interno"), 502, "proveedor"],
      [new Response("<html>", { status: 200, headers: { "Content-Type": "text/html" } }), 502, "proveedor"],
    ];
    for (const [respuestaProveedor, status, codigo] of casos) {
      vaciarCacheVoz();
      fetchMock.mockImplementationOnce(async () => respuestaProveedor);
      const respuesta = await POST(solicitud({ texto: FRASES_DENTI.saludo }));
      expect(respuesta.status).toBe(status);
      const json = await respuesta.json();
      expect(json).toEqual({ codigo });
      expect(JSON.stringify(json)).not.toContain("secreto");
    }
  });

  it("traduce caídas de red o tiempo de espera a proveedor", async () => {
    fetchMock.mockImplementationOnce(async () => { throw new DOMException("timeout", "TimeoutError"); });
    expect((await POST(solicitud({ texto: FRASES_DENTI.saludo }))).status).toBe(502);
  });

  it("GET informa disponibilidad sin exponer configuración", async () => {
    const disponible = await GET(new Request("http://localhost/api/denti/tts"));
    expect(await disponible.json()).toEqual({ disponible: true });
    vi.stubEnv("ELEVENLABS_VOICE_ID", "");
    expect(await (await GET(new Request("http://localhost/api/denti/tts"))).json()).toEqual({ disponible: false });
  });
});

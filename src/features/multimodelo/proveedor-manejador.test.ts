import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfiguracionMultimodelo } from "./configuracion";
import { CABECERA_CONSENTIMIENTO, CONSENTIMIENTO_MULTIMODELO, consultarDisponibilidad, solicitarAnalisis, type DependenciasMultimodelo } from "./manejador";
import { analizarConKidsMl, reiniciarCacheManifiesto } from "./proveedor";
import { respuestaSintetica } from "./fixtures/respuesta-sintetica";

const CFG: Extract<ConfiguracionMultimodelo, { habilitado: true }> = {
  habilitado: true, base: new URL("https://modelos.example.test"), clave: "secreto-de-prueba-".repeat(3),
  modulos: { quality: true, toothseg: true, detect: true, fdi: true, depth: false }, produccion: false,
};
const JPG = new Uint8Array(readFileSync(path.join(__dirname, "fixtures", "sintetica-arcadas.jpg")));
const IMAGEN = { bytes: JPG, info: { mime: "image/jpeg" as const, ancho: 1240, alto: 820 } };
const SOLICITADOS = ["dentaquality", "dentatoothseg", "dentadetect", "dentafdi"];
const manifiesto = (lesion: boolean, seleccion = false) => ({
  deployment_profile: "deployment", models: respuestaSintetica({}, lesion).model_versions,
  ...(seleccion ? { capabilities: { module_selection: true } } : {}),
});
/** Respuesta de un servidor que respetó la selección: LesionSeg activo para Kids pero no ejecutado aquí. */
const respuestaSeleccionada = () => ({
  ...respuestaSintetica({}, false),
  model_versions: respuestaSintetica({}, true).model_versions,
  executed_modules: ["dentaquality_rules", "dentaquality_nn", "dentatoothseg", "dentadetect", "spatial_association", "dentafdi"],
  skipped_modules: { dentalesionseg: "not_requested", dentadepth: "not_requested" },
});
const ok = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
const datosEnviados = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => {
  const form = fetcher.mock.calls[1][1]?.body as FormData;
  return { form, datos: JSON.parse(String(form.get("request_data"))) };
};

describe("proveedor DentaIA Kids ML", () => {
  beforeEach(() => reiniciarCacheManifiesto());

  it("servidor con LesionSeg apagado: envía solo la imagen y parámetros técnicos, con Bearer", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(ok(manifiesto(false)))
      .mockResolvedValueOnce(ok(respuestaSintetica()));
    const r = await analizarConKidsMl(CFG, IMAGEN, fetcher);
    expect(r).toMatchObject({ ok: true, politica: "sin_lesionseg" });
    const [url, init] = fetcher.mock.calls[1];
    expect(String(url)).toBe("https://modelos.example.test/v1/analyze");
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${CFG.clave}`);
    expect(init?.redirect).toBe("error");
    const { form, datos } = datosEnviados(fetcher);
    expect([...form.keys()].sort()).toEqual(["image", "request_data"]);
    expect(datos).toEqual({ intraoral_view: "unknown", orientation: "unknown", analysis_mode: "deployment", include_depth: false });
    expect(JSON.stringify(datos)).not.toMatch(/user|email|name|patient|age/i);
    expect((form.get("image") as File).name).toBe("captura.jpg");
  });

  it("servidor con selección: pide solo Quality, ToothSeg, Detect y FDI aunque LesionSeg esté activo para Kids", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(ok(manifiesto(true, true)))
      .mockResolvedValueOnce(ok(respuestaSeleccionada()));
    const r = await analizarConKidsMl(CFG, IMAGEN, fetcher);
    expect(r).toMatchObject({ ok: true, politica: "con_seleccion" });
    const { datos } = datosEnviados(fetcher);
    expect(datos.modules).toEqual(SOLICITADOS);
    expect(datos.modules).not.toContain("dentalesionseg");
    expect(datos.include_depth).toBe(false);
  });

  it("respeta los interruptores por modelo en la selección enviada", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(ok(manifiesto(true, true)))
      .mockResolvedValueOnce(ok({ ...respuestaSeleccionada(), executed_modules: ["dentaquality_rules", "dentaquality_nn", "dentatoothseg"] }));
    const r = await analizarConKidsMl({ ...CFG, modulos: { ...CFG.modulos, detect: false, fdi: false } }, IMAGEN, fetcher);
    expect(r.ok).toBe(true);
    expect(datosEnviados(fetcher).datos.modules).toEqual(["dentaquality", "dentatoothseg"]);
  });

  it("servidor actual (LesionSeg activo, sin selección): no envía la foto", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(ok(manifiesto(true)));
    expect(await analizarConKidsMl(CFG, IMAGEN, fetcher)).toEqual({ ok: false, fallo: "REMOTE_LESIONSEG_ENABLED" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("si el servidor declara selección pero ejecuta LesionSeg igualmente, se bloquea el resultado", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(ok(manifiesto(true, true)))
      .mockResolvedValueOnce(ok(respuestaSintetica({}, true)));
    expect(await analizarConKidsMl(CFG, IMAGEN, fetcher)).toEqual({ ok: false, fallo: "REMOTE_LESIONSEG_ENABLED" });
  });

  it("si el perfil cambia entre el manifiesto y la inferencia, la respuesta lo delata y se bloquea", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(ok(manifiesto(false))).mockResolvedValueOnce(ok(respuestaSintetica({}, true)));
    expect(await analizarConKidsMl(CFG, IMAGEN, fetcher)).toEqual({ ok: false, fallo: "REMOTE_LESIONSEG_ENABLED" });
  });

  it("falla cerrado: manifiesto caído, 5xx, 401, respuesta inválida o tiempo agotado", async () => {
    expect(await analizarConKidsMl(CFG, IMAGEN, vi.fn<typeof fetch>().mockRejectedValue(new TypeError("red")))).toEqual({ ok: false, fallo: "PROVIDER_UNAVAILABLE" });
    const casos: Array<[Response | Error, string]> = [
      [new Response("x", { status: 502 }), "PROVIDER_UNAVAILABLE"],
      [new Response("{}", { status: 401 }), "PROVIDER_REJECTED"],
      [ok({ detail: "ok" }), "PROVIDER_INVALID_RESPONSE"],
      [new Response("no json", { status: 200 }), "PROVIDER_INVALID_RESPONSE"],
      [new DOMException("t", "TimeoutError"), "PROVIDER_TIMEOUT"],
    ];
    for (const [segunda, fallo] of casos) {
      reiniciarCacheManifiesto();
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(ok(manifiesto(false)));
      if (segunda instanceof Error) fetcher.mockRejectedValueOnce(segunda); else fetcher.mockResolvedValueOnce(segunda);
      expect(await analizarConKidsMl(CFG, IMAGEN, fetcher)).toEqual({ ok: false, fallo });
    }
  });
});

function dependencias(cambios: Partial<DependenciasMultimodelo> = {}): DependenciasMultimodelo & { limite: ReturnType<typeof vi.fn>; analizar: ReturnType<typeof vi.fn> } {
  const limite = vi.fn().mockResolvedValue({ allowed: true });
  const analizar = vi.fn().mockResolvedValue({ ok: true, respuesta: respuestaSintetica(), politica: "sin_lesionseg" });
  return {
    autenticar: vi.fn().mockResolvedValue({ allowed: true, userId: "11111111-1111-4111-8111-111111111111" }),
    tokenDe: () => "token",
    leerPlan: vi.fn().mockResolvedValue("premium"),
    funcionHabilitada: (plan: string) => plan === "premium",
    configuracion: () => CFG,
    consumirLimite: limite,
    estadoServicio: vi.fn().mockResolvedValue("listo"),
    historial: { consentimientoResultados: vi.fn().mockResolvedValue("22222222-2222-4222-8222-222222222222"), guardar: vi.fn().mockResolvedValue({ allowed: true }) },
    ...cambios,
    analizar: (cambios.analizar as never) ?? analizar,
    limite: (cambios.consumirLimite as never) ?? limite,
  } as never;
}

function peticion({ consentimiento = true, cuerpo = JPG as Uint8Array | string, extra = false, url = "https://dentaia.test/api/premium/multimodelo", cabeceras = {} as Record<string, string> } = {}) {
  const form = new FormData();
  form.set("image", new Blob([cuerpo as BlobPart], { type: "image/jpeg" }), "foto.jpg");
  if (extra) form.set("email", "persona@example.test");
  return new Request(url, {
    method: "POST", body: form,
    headers: { Authorization: "Bearer token", ...(consentimiento ? { [CABECERA_CONSENTIMIENTO]: CONSENTIMIENTO_MULTIMODELO } : {}), ...cabeceras },
  });
}

describe("ruta /api/premium/multimodelo", () => {
  it("devuelve la proyección saneada para un paciente Premium con consentimiento", async () => {
    const deps = dependencias();
    const r = await solicitarAnalisis(peticion(), deps);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const { analisis } = await r.json();
    expect(analisis.schema_version).toBe("dentaia.multimodel-analysis.v1");
    expect(analisis.imagen).toEqual({ ancho: 1240, alto: 820 });
    expect(JSON.stringify(analisis)).not.toMatch(/les_0|dentalesionseg|lesion_findings/);
    expect(analisis.modelos).toEqual({ quality: "ok", toothseg: "ok", detect: "ok", fdi: "ok" });
    expect(analisis.garantiaLesionSeg).toBe("sin_lesionseg");
    expect(deps.limite).toHaveBeenCalledTimes(1);
  });

  it("sin sesión responde 401 sin consumir límite ni llamar al modelo", async () => {
    const deps = dependencias({ autenticar: vi.fn().mockResolvedValue({ allowed: false, status: 401, code: "AUTH_REQUIRED" }) });
    expect((await solicitarAnalisis(peticion(), deps)).status).toBe(401);
    expect(deps.limite).not.toHaveBeenCalled();
    expect(deps.analizar).not.toHaveBeenCalled();
  });

  it("rol no autorizado (p. ej. odontólogo sin rol paciente) recibe 403", async () => {
    const deps = dependencias({ autenticar: vi.fn().mockResolvedValue({ allowed: false, status: 403, code: "ACCESS_DENIED" }) });
    expect((await solicitarAnalisis(peticion(), deps)).status).toBe(403);
    expect(deps.analizar).not.toHaveBeenCalled();
  });

  it("plan básico recibe 403 PREMIUM_REQUIRED", async () => {
    const deps = dependencias({ leerPlan: vi.fn().mockResolvedValue("basic") });
    const r = await solicitarAnalisis(peticion(), deps);
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe("PREMIUM_REQUIRED");
    expect(deps.analizar).not.toHaveBeenCalled();
  });

  it("si el plan no se puede verificar falla cerrado con 503", async () => {
    const deps = dependencias({ leerPlan: vi.fn().mockRejectedValue(new Error("db")) });
    expect((await solicitarAnalisis(peticion(), deps)).status).toBe(503);
  });

  it("interruptores apagados: 503 sin leer la imagen", async () => {
    const deps = dependencias({ configuracion: () => ({ habilitado: false, motivo: "disabled" }) });
    const r = await solicitarAnalisis(peticion(), deps);
    expect(r.status).toBe(503);
    expect((await r.json()).code).toBe("FEATURE_NOT_ENABLED");
    expect(deps.limite).not.toHaveBeenCalled();
  });

  it("sin consentimiento: 403 sin consumir límite", async () => {
    const deps = dependencias();
    const r = await solicitarAnalisis(peticion({ consentimiento: false }), deps);
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe("PROCESSING_CONSENT_REQUIRED");
    expect(deps.limite).not.toHaveBeenCalled();
  });

  it("aplica el limitador con Retry-After y falla cerrado si no está disponible", async () => {
    const limitado = dependencias({ consumirLimite: vi.fn().mockResolvedValue({ allowed: false, status: 429, retryAfter: 120 }) });
    const r = await solicitarAnalisis(peticion(), limitado);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("120");
    const caido = dependencias({ consumirLimite: vi.fn().mockResolvedValue({ allowed: false, status: 503 }) });
    expect((await solicitarAnalisis(peticion(), caido)).status).toBe(503);
    expect(caido.analizar).not.toHaveBeenCalled();
  });

  it("valida la imagen por su firma real y rechaza campos adicionales", async () => {
    const deps = dependencias();
    expect((await solicitarAnalisis(peticion({ cuerpo: "<svg/>" }), deps)).status).toBe(415);
    expect((await solicitarAnalisis(peticion({ extra: true }), deps)).status).toBe(422);
    expect((await solicitarAnalisis(peticion({ url: "https://dentaia.test/api/premium/multimodelo?user=1" }), deps)).status).toBe(400);
    expect(deps.analizar).not.toHaveBeenCalled();
  });

  it("traduce los fallos del proveedor sin exponer detalles internos", async () => {
    const casos: Array<[string, number, string]> = [
      ["PROVIDER_TIMEOUT", 504, "PROVIDER_TIMEOUT"],
      ["PROVIDER_UNAVAILABLE", 503, "PROVIDER_UNAVAILABLE"],
      ["PROVIDER_INVALID_RESPONSE", 502, "PROVIDER_INVALID_RESPONSE"],
      ["REMOTE_LESIONSEG_ENABLED", 503, "SERVICE_NOT_APPROVED"],
    ];
    for (const [fallo, status, code] of casos) {
      const r = await solicitarAnalisis(peticion(), dependencias({ analizar: vi.fn().mockResolvedValue({ ok: false, fallo }) }));
      expect(r.status).toBe(status);
      const cuerpo = await r.json();
      expect(cuerpo.code).toBe(code);
      expect(JSON.stringify(cuerpo)).not.toMatch(/railway|http|secreto/i);
    }
  });

  it("GET informa la disponibilidad sin enviar imágenes", async () => {
    const get = (deps: DependenciasMultimodelo) => consultarDisponibilidad(new Request("https://dentaia.test/api/premium/multimodelo", { headers: { Authorization: "Bearer token" } }), deps);
    expect(await (await get(dependencias())).json()).toMatchObject({ disponible: true, modulos: CFG.modulos });
    expect(await (await get(dependencias({ leerPlan: vi.fn().mockResolvedValue("basic") }))).json()).toEqual({ disponible: false, motivo: "PREMIUM_REQUIRED" });
    expect(await (await get(dependencias({ estadoServicio: vi.fn().mockResolvedValue("no_aprobado") }))).json()).toMatchObject({ disponible: false, motivo: "SERVICE_NOT_APPROVED" });
    const anonimo = dependencias({ autenticar: vi.fn().mockResolvedValue({ allowed: false, status: 401, code: "AUTH_REQUIRED" }) });
    expect((await get(anonimo)).status).toBe(401);
  });
});

describe("guardado en el Historial Premium (DI-214) desde DentaDetect", () => {
  const OPERACION = "33333333-3333-4333-8333-333333333333";
  const guardar = { "x-dentaia-guardar": "1", "x-dentaia-operacion": OPERACION };

  it("sin solicitud de guardado no consulta ni escribe el historial", async () => {
    const deps = dependencias();
    const r = await solicitarAnalisis(peticion(), deps);
    expect(await r.json()).not.toHaveProperty("guardado");
    expect(deps.historial.consentimientoResultados).not.toHaveBeenCalled();
    expect(deps.historial.guardar).not.toHaveBeenCalled();
  });

  it("guarda el resultado del proveedor con la clave de operación como id y el consentimiento vigente", async () => {
    const deps = dependencias();
    const r = await solicitarAnalisis(peticion({ cabeceras: guardar }), deps);
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo.guardado).toEqual({ id: OPERACION });
    expect(deps.historial.guardar).toHaveBeenCalledTimes(1);
    const [contexto, evaluacion] = vi.mocked(deps.historial.guardar).mock.calls[0];
    expect(contexto).toEqual({ accessToken: "token", userId: "11111111-1111-4111-8111-111111111111" });
    expect(evaluacion).toMatchObject({ id: OPERACION, resultConsentId: "22222222-2222-4222-8222-222222222222", captureProtocol: null });
    expect(evaluacion.result.schema_version).toBe("dentaia.premium-vision-result.v1");
    expect(evaluacion.result.provider.id).toBe("rf-detr-premium");
    expect(evaluacion.result.model.identifier).toBe("dentaia-kids-ml/dentadetect");
  });

  it("sin consentimiento de resultados responde 409 antes de gastar el límite o llamar al modelo", async () => {
    const deps = dependencias({ historial: { consentimientoResultados: vi.fn().mockResolvedValue(null), guardar: vi.fn() } });
    const r = await solicitarAnalisis(peticion({ cabeceras: guardar }), deps);
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe("HISTORY_CONSENT_REQUIRED");
    expect(deps.limite).not.toHaveBeenCalled();
    expect(deps.analizar).not.toHaveBeenCalled();
  });

  it("si el historial no responde falla cerrado con 503 sin analizar", async () => {
    const deps = dependencias({ historial: { consentimientoResultados: vi.fn().mockRejectedValue(new Error("x")), guardar: vi.fn() } });
    const r = await solicitarAnalisis(peticion({ cabeceras: guardar }), deps);
    expect(r.status).toBe(503);
    expect(deps.analizar).not.toHaveBeenCalled();
  });

  it("rechaza una clave de operación inválida", async () => {
    const deps = dependencias();
    const r = await solicitarAnalisis(peticion({ cabeceras: { "x-dentaia-guardar": "1", "x-dentaia-operacion": "no-es-uuid" } }), deps);
    expect(r.status).toBe(400);
    expect(deps.limite).not.toHaveBeenCalled();
  });

  it("si la escritura firmada falla conserva el análisis y lo indica", async () => {
    const deps = dependencias({ historial: { consentimientoResultados: vi.fn().mockResolvedValue("22222222-2222-4222-8222-222222222222"), guardar: vi.fn().mockRejectedValue(new Error("PREMIUM_INGEST_REJECTED")) } });
    const r = await solicitarAnalisis(peticion({ cabeceras: guardar }), deps);
    const cuerpo = await r.json();
    expect(r.status).toBe(200);
    expect(cuerpo.analisis).toBeTruthy();
    expect(cuerpo).toMatchObject({ guardado: null, errorGuardado: "SAVE_FAILED" });
  });

  it("no fabrica una evaluación si DentaDetect no produjo resultado", async () => {
    const deps = dependencias({ configuracion: () => ({ ...CFG, modulos: { ...CFG.modulos, detect: false } }) });
    const r = await solicitarAnalisis(peticion({ cabeceras: guardar }), deps);
    expect(await r.json()).toMatchObject({ guardado: null, errorGuardado: "NOT_PERSISTABLE" });
    expect(deps.historial.guardar).not.toHaveBeenCalled();
  });
});

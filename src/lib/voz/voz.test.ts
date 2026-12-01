import { describe, expect, it, vi } from "vitest";
import { crearReproductor } from "./reproductorAudio";
import { crearClienteVozNatural } from "./vozNaturalCliente";

/* Audio falso: no reproduce nada, solo registra llamadas. */
function audioFalso() {
  const a = {
    src: "", currentTime: 0, onended: null as null | (() => void), onerror: null as null | (() => void),
    reproduciendo: false,
    play: vi.fn(async () => { a.reproduciendo = true; }),
    pause: vi.fn(() => { a.reproduciendo = false; }),
    removeAttribute: vi.fn((n: string) => { if (n === "src") a.src = ""; }),
    load: vi.fn(),
  };
  return a;
}

describe("reproductor de audio de Denti", () => {
  it("reproduce, pausa, reanuda y termina", async () => {
    const a = audioFalso();
    const r = crearReproductor(() => a);
    const estados: string[] = [];
    r.suscribir(e => estados.push(e));
    const fin = r.reproducir("blob:uno");
    expect(a.src).toBe("blob:uno");
    expect(r.estado).toBe("reproduciendo");
    r.pausar();
    expect(a.pause).toHaveBeenCalled();
    expect(r.estado).toBe("pausado");
    r.reanudar();
    expect(a.play).toHaveBeenCalledTimes(2);
    expect(r.estado).toBe("reproduciendo");
    a.onended?.();
    await expect(fin).resolves.toBe("fin");
    expect(estados).toEqual(["reproduciendo", "pausado", "reproduciendo", "inactivo"]);
  });

  it("detener resuelve como detenido", async () => {
    const r = crearReproductor(() => audioFalso());
    const fin = r.reproducir("blob:uno");
    r.detener();
    await expect(fin).resolves.toBe("detenido");
    expect(r.estado).toBe("inactivo");
  });

  it("nunca reproduce dos audios a la vez: el nuevo detiene al anterior", async () => {
    const a = audioFalso();
    const r = crearReproductor(() => a);
    const primero = r.reproducir("blob:uno");
    const segundo = r.reproducir("blob:dos");
    await expect(primero).resolves.toBe("detenido");
    expect(a.src).toBe("blob:dos");
    a.onended?.();
    await expect(segundo).resolves.toBe("fin");
  });

  it("informa error si el navegador bloquea la reproducción", async () => {
    const a = audioFalso();
    a.play.mockRejectedValueOnce(new Error("NotAllowedError"));
    await expect(crearReproductor(() => a).reproducir("blob:uno")).resolves.toBe("error");
  });

  it("liberar detiene y suelta el elemento", async () => {
    const a = audioFalso();
    const r = crearReproductor(() => a);
    const fin = r.reproducir("blob:uno");
    r.liberar();
    await expect(fin).resolves.toBe("detenido");
    expect(a.removeAttribute).toHaveBeenCalledWith("src");
    expect(a.load).toHaveBeenCalled();
  });
});

const audioOk = () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
const errorJson = (status: number, codigo: string) => Response.json({ codigo }, { status });
function cliente(fetchFn: ReturnType<typeof vi.fn>, token: string | null = "token-sintetico") {
  let n = 0;
  const revocar = vi.fn();
  const c = crearClienteVozNatural({
    obtenerToken: async () => token, fetchFn: fetchFn as unknown as typeof fetch,
    crearURL: () => `blob:audio-${++n}`, revocarURL: revocar, maxCache: 2,
  });
  return { c, revocar };
}

describe("cliente de voz natural", () => {
  it("pide el audio una sola vez y luego usa la caché de la sesión", async () => {
    const fetchFn = vi.fn(async () => audioOk());
    const { c } = cliente(fetchFn);
    expect(await c.obtener("Hola, soy Denti.")).toEqual({ tipo: "audio", url: "blob:audio-1" });
    expect(await c.obtener("Hola,  soy Denti. ")).toEqual({ tipo: "audio", url: "blob:audio-1" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ texto: "Hola, soy Denti." });
  });

  it("evita peticiones duplicadas simultáneas", async () => {
    let soltar: (r: Response) => void = () => {};
    const fetchFn = vi.fn(() => new Promise<Response>(r => { soltar = r; }));
    const { c } = cliente(fetchFn);
    const a = c.obtener("Texto", "firma");
    const b = c.obtener("Texto", "firma");
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    soltar(audioOk());
    expect(await a).toEqual(await b);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("envía la firma del chat junto con el texto", async () => {
    const fetchFn = vi.fn(async () => audioOk());
    await cliente(fetchFn).c.obtener("Respuesta", "123.abc");
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ texto: "Respuesta", firma: "123.abc" });
  });

  it("se desactiva para la sesión cuando la cuota se agota", async () => {
    const fetchFn = vi.fn(async () => errorJson(503, "cuota"));
    const { c } = cliente(fetchFn);
    expect(await c.obtener("Uno")).toEqual({ tipo: "respaldo", motivo: "cuota" });
    expect(await c.obtener("Dos")).toEqual({ tipo: "respaldo", motivo: "cuota" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await c.disponible()).toBe(false);
  });

  it("no reintenta textos no autorizados, pero sí otros textos", async () => {
    const fetchFn = vi.fn(async () => errorJson(403, "no_autorizado"));
    const { c } = cliente(fetchFn);
    await c.obtener("Texto libre");
    await c.obtener("Texto libre");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    fetchFn.mockImplementationOnce(async () => audioOk());
    expect((await c.obtener("Otro")).tipo).toBe("audio");
  });

  it("un límite temporal no desactiva la sesión", async () => {
    const fetchFn = vi.fn(async () => errorJson(429, "limite"));
    const { c } = cliente(fetchFn);
    expect(await c.obtener("Uno")).toEqual({ tipo: "respaldo", motivo: "limite" });
    fetchFn.mockImplementationOnce(async () => audioOk());
    expect((await c.obtener("Uno")).tipo).toBe("audio");
  });

  it("usa respaldo ante errores de red o sin sesión, sin lanzar", async () => {
    const fetchFn = vi.fn(async () => { throw new TypeError("offline"); });
    expect(await cliente(fetchFn).c.obtener("Uno")).toEqual({ tipo: "respaldo", motivo: "red" });
    expect(await cliente(vi.fn(), null).c.obtener("Uno")).toEqual({ tipo: "respaldo", motivo: "sin_sesion" });
  });

  it("limita la caché y libera las URL de audio", async () => {
    const fetchFn = vi.fn(async () => audioOk());
    const { c, revocar } = cliente(fetchFn);
    await c.obtener("Uno"); await c.obtener("Dos"); await c.obtener("Tres");
    expect(revocar).toHaveBeenCalledWith("blob:audio-1");
    c.liberar();
    expect(revocar).toHaveBeenCalledWith("blob:audio-2");
    expect(revocar).toHaveBeenCalledWith("blob:audio-3");
  });

  it("consulta la disponibilidad una sola vez", async () => {
    const fetchFn = vi.fn(async () => Response.json({ disponible: true }));
    const { c } = cliente(fetchFn);
    expect(await c.disponible()).toBe(true);
    expect(await c.disponible()).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

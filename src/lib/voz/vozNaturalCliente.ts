/**
 * Cliente de navegador para la voz natural de Denti (/api/denti/tts).
 * - Caché por sesión (URL de objeto) y deduplicación de peticiones en curso.
 * - Si la cuota se agota o el servicio no está configurado, se desactiva para el resto de la sesión.
 * - Si un texto no está autorizado o no es apto, no se vuelve a pedir: se usa el respaldo.
 * Nunca guarda audios fuera de la memoria de la pestaña.
 */
export type MotivoRespaldo = "no_disponible" | "cuota" | "limite" | "no_autorizado" | "contenido_no_apto" | "proveedor" | "red" | "sin_sesion";
export type ResultadoVozNatural = { tipo: "audio"; url: string } | { tipo: "respaldo"; motivo: MotivoRespaldo };

type Dependencias = {
  obtenerToken: () => Promise<string | null>;
  fetchFn?: typeof fetch;
  crearURL?: (blob: Blob) => string;
  revocarURL?: (url: string) => void;
  maxCache?: number;
};

const MOTIVOS = new Set<MotivoRespaldo>(["no_disponible", "cuota", "limite", "no_autorizado", "contenido_no_apto", "proveedor"]);
const DE_SESION = new Set<MotivoRespaldo>(["no_disponible", "cuota"]);
const DEL_TEXTO = new Set<MotivoRespaldo>(["no_autorizado", "contenido_no_apto"]);

export const claveTextoVoz = (texto: string) => texto.replace(/\s+/g, " ").trim();

export function crearClienteVozNatural({
  obtenerToken, fetchFn = (...a) => fetch(...a), crearURL = b => URL.createObjectURL(b), revocarURL = u => URL.revokeObjectURL(u), maxCache = 20,
}: Dependencias) {
  const cache = new Map<string, string>();
  const enCurso = new Map<string, Promise<ResultadoVozNatural>>();
  const rechazados = new Set<string>();
  let desactivada: MotivoRespaldo | null = null;
  let disponibilidad: Promise<boolean> | null = null;

  function guardar(clave: string, url: string) {
    cache.set(clave, url);
    while (cache.size > maxCache) {
      const [antigua, urlAntigua] = cache.entries().next().value as [string, string];
      cache.delete(antigua);
      revocarURL(urlAntigua);
    }
  }

  async function pedir(clave: string, texto: string, firma?: string): Promise<ResultadoVozNatural> {
    const token = await obtenerToken().catch(() => null);
    if (!token) return { tipo: "respaldo", motivo: "sin_sesion" };
    let respuesta: Response;
    try {
      respuesta = await fetchFn("/api/denti/tts", {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(firma ? { texto, firma } : { texto }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch { return { tipo: "respaldo", motivo: "red" }; }
    if (respuesta.ok && (respuesta.headers.get("content-type") ?? "").startsWith("audio/")) {
      const url = crearURL(await respuesta.blob());
      guardar(clave, url);
      return { tipo: "audio", url };
    }
    let motivo: MotivoRespaldo = "proveedor";
    try {
      const codigo = (await respuesta.json() as { codigo?: unknown })?.codigo;
      if (typeof codigo === "string" && MOTIVOS.has(codigo as MotivoRespaldo)) motivo = codigo as MotivoRespaldo;
    } catch { /* cuerpo no JSON */ }
    if (DE_SESION.has(motivo)) desactivada = motivo;
    if (DEL_TEXTO.has(motivo)) rechazados.add(clave);
    return { tipo: "respaldo", motivo };
  }

  return {
    get desactivada() { return desactivada; },
    /** Consulta una sola vez por sesión si el servidor tiene la voz natural configurada. */
    disponible(): Promise<boolean> {
      if (desactivada) return Promise.resolve(false);
      disponibilidad ??= (async () => {
        const token = await obtenerToken().catch(() => null);
        if (!token) { disponibilidad = null; return false; }
        try {
          const r = await fetchFn("/api/denti/tts", { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
          const ok = r.ok && (await r.json() as { disponible?: unknown })?.disponible === true;
          if (!ok) desactivada = "no_disponible";
          return ok;
        } catch { disponibilidad = null; return false; }
      })();
      return disponibilidad;
    },
    /** Obtiene el audio de un texto; nunca lanza: si no es posible, indica el motivo del respaldo. */
    obtener(texto: string, firma?: string): Promise<ResultadoVozNatural> {
      const clave = claveTextoVoz(texto);
      if (!clave) return Promise.resolve({ tipo: "respaldo", motivo: "no_autorizado" });
      if (desactivada) return Promise.resolve({ tipo: "respaldo", motivo: desactivada });
      if (rechazados.has(clave)) return Promise.resolve({ tipo: "respaldo", motivo: "no_autorizado" });
      const guardada = cache.get(clave);
      if (guardada) return Promise.resolve({ tipo: "audio", url: guardada });
      const pendiente = enCurso.get(clave);
      if (pendiente) return pendiente;
      const promesa = pedir(clave, texto, firma).finally(() => enCurso.delete(clave));
      enCurso.set(clave, promesa);
      return promesa;
    },
    /** Libera las URL de audio de la sesión. */
    liberar() {
      cache.forEach(url => revocarURL(url));
      cache.clear();
      enCurso.clear();
    },
  };
}
export type ClienteVozNatural = ReturnType<typeof crearClienteVozNatural>;

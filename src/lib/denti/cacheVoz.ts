import "server-only";

/** Máximo de caracteres que se envían al proveedor por respuesta (protege la cuota mensual). */
export const MAX_CARACTERES_VOZ = 600;

/** Recorta en un final de frase sin pasar del máximo. */
export function recortarParaVoz(texto: string, maximo = MAX_CARACTERES_VOZ): string {
  if (texto.length <= maximo) return texto;
  const corte = texto.slice(0, maximo);
  const fin = Math.max(corte.lastIndexOf(". "), corte.lastIndexOf("? "), corte.lastIndexOf("! "));
  return fin > maximo * 0.4 ? corte.slice(0, fin + 1) : `${corte.slice(0, corte.lastIndexOf(" ")).trim()}…`;
}

/* Caché de audio en el proceso: frases repetidas no vuelven a consumir créditos. La clave es un hash, sin datos personales. */
const CACHE_MAX = 40;
const cache = new Map<string, ArrayBuffer>();
export const leerCacheVoz = (clave: string) => cache.get(clave);
export function guardarCacheVoz(clave: string, audio: ArrayBuffer) {
  cache.delete(clave);
  cache.set(clave, audio);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}
export function vaciarCacheVoz() { cache.clear(); }

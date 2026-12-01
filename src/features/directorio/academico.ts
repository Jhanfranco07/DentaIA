import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

/** Etiqueta visible de los perfiles ficticios habilitados para la demostración académica. */
export const ETIQUETA_ACADEMICA = "Demostración académica · Profesional y clínica ficticios";
export const AVISO_ACADEMICO =
  "Perfil ficticio para la exposición universitaria. Las citas, evaluaciones y atenciones son de práctica y solo están disponibles para cuentas de demostración. No es atención odontológica real.";

/**
 * Perfiles de demostración habilitados por un administrador para la modalidad académica.
 * Es información pública (la base solo devuelve identificadores de perfiles ficticios activos). Lectura por GET:
 * la función es STABLE y no modifica datos.
 * Si la consulta falla devuelve un conjunto vacío: la interfaz los trata como demostración normal.
 */
export async function cargarOdontologosAcademicos(signal?: AbortSignal): Promise<Set<string>> {
  try {
    let consulta = getSupabaseBrowserClient().rpc("dentaia_odontologos_academicos", {}, { get: true });
    if (signal) consulta = consulta.abortSignal(signal);
    const { data, error } = await consulta;
    return !error && Array.isArray(data) ? new Set(data.filter((id): id is string => typeof id === "string")) : new Set();
  } catch {
    return new Set();
  }
}

/** Indica si la sesión actual pertenece al lote de demostración académica (solo puede citarse con perfiles académicos). */
export async function soyCuentaAcademica(): Promise<boolean> {
  try {
    const { data, error } = await getSupabaseBrowserClient().rpc("dentaia_soy_cuenta_academica", {}, { get: true });
    return !error && data === true;
  } catch {
    return false;
  }
}

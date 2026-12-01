import { MODULOS_MULTIMODELO, type ModulosActivos } from "./contrato.ts";

/**
 * Interruptores del análisis multimodelo. Todo está denegado por defecto:
 * - `DENTAIA_MULTIMODEL_ENABLED=true` activa la función.
 * - En producción se exige además `DENTAIA_MULTIMODEL_PRODUCTION_ENABLED=true`.
 * - Cada modelo tiene su propio interruptor `DENTAIA_MULTIMODEL_<MODULO>=true`.
 * - Si el servicio remoto reporta LesionSeg activo, se rechaza la llamada. Solo fuera de producción
 *   `DENTAIA_MULTIMODEL_ALLOW_REMOTE_LESIONSEG=true` permite continuar (sus salidas se descartan igual).
 */
export type ConfiguracionMultimodelo =
  | {
    habilitado: true;
    base: URL;
    clave: string;
    modulos: ModulosActivos;
    produccion: boolean;
    toleraLesionSegRemoto: boolean;
  }
  | { habilitado: false; motivo: "disabled" | "production_disabled" | "credentials_missing" | "target_invalid" | "no_modules" };

const ENV_MODULO: Record<(typeof MODULOS_MULTIMODELO)[number], string> = {
  quality: "DENTAIA_MULTIMODEL_QUALITY",
  toothseg: "DENTAIA_MULTIMODEL_TOOTHSEG",
  detect: "DENTAIA_MULTIMODEL_DETECT",
  fdi: "DENTAIA_MULTIMODEL_FDI",
  depth: "DENTAIA_MULTIMODEL_DEPTH",
};

export function configuracionMultimodelo(env: NodeJS.ProcessEnv): ConfiguracionMultimodelo {
  if (env.DENTAIA_MULTIMODEL_ENABLED !== "true") return { habilitado: false, motivo: "disabled" };
  const produccion = env.VERCEL_ENV === "production" || (env.NODE_ENV === "production" && !env.VERCEL_ENV);
  if (produccion && env.DENTAIA_MULTIMODEL_PRODUCTION_ENABLED !== "true") return { habilitado: false, motivo: "production_disabled" };

  const clave = env.DENTAIA_KIDS_ML_API_KEY?.trim();
  if (!clave || clave.length < 16 || /\s/.test(clave)) return { habilitado: false, motivo: "credentials_missing" };

  let base: URL;
  try {
    base = new URL(env.DENTAIA_KIDS_ML_URL ?? "");
  } catch {
    return { habilitado: false, motivo: "target_invalid" };
  }
  const local = env.NODE_ENV === "development" && base.protocol === "http:" && ["127.0.0.1", "localhost"].includes(base.hostname);
  if ((!local && base.protocol !== "https:") || base.username || base.password || base.search || base.hash
    || !["", "/"].includes(base.pathname)) return { habilitado: false, motivo: "target_invalid" };

  const modulos = Object.fromEntries(MODULOS_MULTIMODELO.map(m => [m, env[ENV_MODULO[m]] === "true"])) as Record<(typeof MODULOS_MULTIMODELO)[number], boolean>;
  // FDI depende de la segmentación de dientes; la calidad es el filtro previo obligatorio.
  if (!modulos.toothseg) modulos.fdi = false;
  if (!modulos.quality || (!modulos.toothseg && !modulos.detect)) return { habilitado: false, motivo: "no_modules" };
  // DentaDepth queda fuera de esta versión: solo profundidad relativa, sin uso en la interfaz.
  modulos.depth = false;

  return {
    habilitado: true,
    base: new URL(base.origin),
    clave,
    modulos,
    produccion,
    toleraLesionSegRemoto: !produccion && env.DENTAIA_MULTIMODEL_ALLOW_REMOTE_LESIONSEG === "true",
  };
}

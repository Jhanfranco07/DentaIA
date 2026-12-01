import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { configuracionMultimodelo } from "./configuracion";
import { inspeccionarImagen } from "./imagen";

const fixture = (n: string) => new Uint8Array(readFileSync(path.join(__dirname, "fixtures", n)));

describe("inspección de imagen en el servidor", () => {
  it("lee firma y dimensiones reales de JPEG, PNG y WebP", () => {
    expect(inspeccionarImagen(fixture("sintetica-arcadas.jpg"))).toEqual({ mime: "image/jpeg", ancho: 1240, alto: 820 });
    expect(inspeccionarImagen(fixture("liso-640x480.png"))).toEqual({ mime: "image/png", ancho: 640, alto: 480 });
    expect(inspeccionarImagen(fixture("liso-512x300.webp"))).toEqual({ mime: "image/webp", ancho: 512, alto: 300 });
    expect(inspeccionarImagen(fixture("liso-512x300-lossless.webp"))).toEqual({ mime: "image/webp", ancho: 512, alto: 300 });
  });

  it("rechaza archivos disfrazados, vacíos, enormes o con dimensiones fuera de rango", () => {
    expect(inspeccionarImagen(new Uint8Array())).toBe("IMAGE_EMPTY");
    expect(inspeccionarImagen(new TextEncoder().encode("<svg onload=alert(1)></svg>"))).toBe("IMAGE_TYPE_UNSUPPORTED");
    expect(inspeccionarImagen(fixture("liso-300.gif"))).toBe("IMAGE_TYPE_UNSUPPORTED");
    expect(inspeccionarImagen(fixture("liso-100.jpg"))).toBe("IMAGE_DIMENSIONS_INVALID");
    expect(inspeccionarImagen(fixture("liso-5000x300.jpg"))).toBe("IMAGE_DIMENSIONS_INVALID");
    expect(inspeccionarImagen(new Uint8Array(9 * 1024 * 1024))).toBe("IMAGE_TOO_LARGE");
  });
});

const BASE = {
  DENTAIA_MULTIMODEL_ENABLED: "true",
  DENTAIA_KIDS_ML_URL: "https://modelos.example.test",
  DENTAIA_KIDS_ML_API_KEY: "k".repeat(40),
  DENTAIA_MULTIMODEL_QUALITY: "true",
  DENTAIA_MULTIMODEL_TOOTHSEG: "true",
  DENTAIA_MULTIMODEL_DETECT: "true",
  DENTAIA_MULTIMODEL_FDI: "true",
  NODE_ENV: "test",
} as unknown as NodeJS.ProcessEnv;
const env = (cambios: Record<string, string | undefined>) => ({ ...BASE, ...cambios }) as NodeJS.ProcessEnv;

describe("interruptores denegados por defecto", () => {
  it("está apagado sin configuración explícita", () => {
    expect(configuracionMultimodelo({} as NodeJS.ProcessEnv)).toEqual({ habilitado: false, motivo: "disabled" });
    expect(configuracionMultimodelo(env({ DENTAIA_MULTIMODEL_ENABLED: "1" }))).toMatchObject({ habilitado: false });
  });

  it("producción exige su propio interruptor", () => {
    expect(configuracionMultimodelo(env({ VERCEL_ENV: "production" }))).toEqual({ habilitado: false, motivo: "production_disabled" });
    expect(configuracionMultimodelo(env({ VERCEL_ENV: "production", DENTAIA_MULTIMODEL_PRODUCTION_ENABLED: "true" }))).toMatchObject({ habilitado: true, produccion: true });
  });

  it("exige credencial y destino HTTPS sin credenciales ni rutas", () => {
    expect(configuracionMultimodelo(env({ DENTAIA_KIDS_ML_API_KEY: "" }))).toMatchObject({ motivo: "credentials_missing" });
    expect(configuracionMultimodelo(env({ DENTAIA_KIDS_ML_URL: "http://modelos.example.test" }))).toMatchObject({ motivo: "target_invalid" });
    expect(configuracionMultimodelo(env({ DENTAIA_KIDS_ML_URL: "https://u:p@modelos.example.test" }))).toMatchObject({ motivo: "target_invalid" });
    expect(configuracionMultimodelo(env({ DENTAIA_KIDS_ML_URL: "https://modelos.example.test/otro" }))).toMatchObject({ motivo: "target_invalid" });
    expect(configuracionMultimodelo(env({ DENTAIA_KIDS_ML_URL: "http://127.0.0.1:8000", NODE_ENV: "development" }))).toMatchObject({ habilitado: true });
  });

  it("cada modelo se activa por separado; FDI depende de la segmentación y DentaDepth queda fuera", () => {
    const sinSeg = configuracionMultimodelo(env({ DENTAIA_MULTIMODEL_TOOTHSEG: undefined, DENTAIA_MULTIMODEL_DEPTH: "true" }));
    expect(sinSeg).toMatchObject({ habilitado: true, modulos: { toothseg: false, fdi: false, depth: false, detect: true } });
    expect(configuracionMultimodelo(env({ DENTAIA_MULTIMODEL_QUALITY: undefined }))).toMatchObject({ motivo: "no_modules" });
  });

  it("la tolerancia a LesionSeg remoto nunca aplica en producción", () => {
    expect(configuracionMultimodelo(env({ DENTAIA_MULTIMODEL_ALLOW_REMOTE_LESIONSEG: "true" }))).toMatchObject({ toleraLesionSegRemoto: true });
    expect(configuracionMultimodelo(env({ VERCEL_ENV: "production", DENTAIA_MULTIMODEL_PRODUCTION_ENABLED: "true", DENTAIA_MULTIMODEL_ALLOW_REMOTE_LESIONSEG: "true" })))
      .toMatchObject({ toleraLesionSegRemoto: false });
  });
});

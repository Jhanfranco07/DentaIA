/**
 * Inspección de la imagen en el servidor sin decodificarla: firma real (no el MIME declarado)
 * y dimensiones leídas de la cabecera. Evita enviar al servicio remoto archivos disfrazados,
 * imágenes gigantes (bombas de descompresión) o formatos no admitidos.
 */
export const MAX_BYTES_MULTIMODELO = 8 * 1024 * 1024;
export const MAX_LADO_MULTIMODELO = 4096;
export const MIN_LADO_MULTIMODELO = 256;

export type ImagenInspeccionada = { mime: "image/jpeg" | "image/png" | "image/webp"; ancho: number; alto: number };

function jpeg(b: Uint8Array): { ancho: number; alto: number } | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marca = b[i + 1];
    if (marca === 0xd8 || marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7)) { i += 2; continue; }
    const largo = (b[i + 2] << 8) | b[i + 3];
    if (largo < 2) return null;
    // SOF0..SOF15 salvo DHT (C4), JPG (C8) y DAC (CC).
    if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
      return { alto: (b[i + 5] << 8) | b[i + 6], ancho: (b[i + 7] << 8) | b[i + 8] };
    }
    i += 2 + largo;
  }
  return null;
}

function png(b: Uint8Array) {
  if (b.length < 24 || String.fromCharCode(...b.subarray(12, 16)) !== "IHDR") return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { ancho: v.getUint32(16), alto: v.getUint32(20) };
}

function webp(b: Uint8Array) {
  if (b.length < 30) return null;
  const tipo = String.fromCharCode(...b.subarray(12, 16));
  if (tipo === "VP8 ") return { ancho: ((b[27] << 8) | b[26]) & 0x3fff, alto: ((b[29] << 8) | b[28]) & 0x3fff };
  if (tipo === "VP8L") {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return { ancho: (bits & 0x3fff) + 1, alto: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (tipo === "VP8X") return { ancho: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), alto: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
  return null;
}

export type ErrorImagen = "IMAGE_EMPTY" | "IMAGE_TOO_LARGE" | "IMAGE_TYPE_UNSUPPORTED" | "IMAGE_DIMENSIONS_INVALID";

export function inspeccionarImagen(bytes: Uint8Array): ImagenInspeccionada | ErrorImagen {
  if (!bytes.length) return "IMAGE_EMPTY";
  if (bytes.length > MAX_BYTES_MULTIMODELO) return "IMAGE_TOO_LARGE";
  let mime: ImagenInspeccionada["mime"] | null = null;
  let dim: { ancho: number; alto: number } | null = null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) { mime = "image/jpeg"; dim = jpeg(bytes); }
  else if (bytes.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => bytes[i] === x)) { mime = "image/png"; dim = png(bytes); }
  else if (String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") { mime = "image/webp"; dim = webp(bytes); }
  if (!mime) return "IMAGE_TYPE_UNSUPPORTED";
  if (!dim || dim.ancho < MIN_LADO_MULTIMODELO || dim.alto < MIN_LADO_MULTIMODELO
    || dim.ancho > MAX_LADO_MULTIMODELO || dim.alto > MAX_LADO_MULTIMODELO) return "IMAGE_DIMENSIONS_INVALID";
  return { mime, ancho: dim.ancho, alto: dim.alto };
}

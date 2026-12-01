import assert from "node:assert/strict";
import test from "node:test";
import config from "../../../next.config.ts";

test("la política permite cámara, micrófono (voz de Denti) y geolocalización solo al propio origen", async () => {
  const rutas = await config.headers();
  const politica = rutas.flatMap(ruta => ruta.headers)
    .find(header => header.key.toLowerCase() === "permissions-policy")?.value;

  assert.equal(politica, "camera=(self), microphone=(self), geolocation=(self)");
  // Ningún origen externo ni comodín puede obtener estos permisos.
  assert.doesNotMatch(politica ?? "", /\*|https?:/);
});

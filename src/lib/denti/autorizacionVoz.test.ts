import { describe, expect, it } from "vitest";
import { AYUDA_VOZ, FRASES_DENTI, GUIAS_MODULO, explicarModulo, fraseTeLlevo, presentarModulo, saludoConversacion } from "@/features/asistente/guiaModulos";
import { responderOrientacion } from "@/features/asistente/motor";
import { contieneDatosSensibles, esTextoLocalAutorizado } from "./autorizacionVoz";

describe("catálogo de frases autorizadas para voz natural", () => {
  it("incluye las frases fijas, guías de módulo y respuestas locales", () => {
    const textos = [
      AYUDA_VOZ, ...Object.values(FRASES_DENTI), saludoConversacion(null),
      ...GUIAS_MODULO.flatMap(g => [explicarModulo(g), presentarModulo(g), saludoConversacion(g), fraseTeLlevo(g.titulo)]),
      responderOrientacion("¿cómo uso el hilo dental?").texto, responderOrientacion("hola").texto,
    ];
    for (const texto of textos) expect(esTextoLocalAutorizado(texto), texto.slice(0, 40)).toBe(true);
  });

  it("tolera diferencias de espacios pero rechaza texto libre", () => {
    expect(esTextoLocalAutorizado(`  ${FRASES_DENTI.saludo.replace(/ /g, "  ")} `)).toBe(true);
    expect(esTextoLocalAutorizado("Te llevo a cualquier sitio que yo diga.")).toBe(false);
    expect(esTextoLocalAutorizado("Hola, María. Te escucho.")).toBe(false);
    expect(esTextoLocalAutorizado("")).toBe(false);
  });

  it("no autoriza resultados de fotografías (información clínica)", () => {
    const conFoto = responderOrientacion("mi resultado", { evaluable: true, variacionesColor: 2, posiblesAusencias: 1, posiblesApiñamientos: 0 }).texto;
    expect(esTextoLocalAutorizado(conFoto)).toBe(false);
  });
});

describe("filtro de datos personales", () => {
  it.each([
    "Escribe a paciente@example.test",
    "Visita https://example.test",
    "Mi DNI es 12345678",
    "Llámame al 987 654 321",
    "Teléfono +51 987654321",
  ])("detecta: %s", texto => expect(contieneDatosSensibles(texto)).toBe(true));

  it.each([
    "Cepíllate dos minutos, dos veces al día.",
    "Usa la cámara a unos 20–30 cm.",
    "Hoy llevas 2 de 4 actividades.",
  ])("permite: %s", texto => expect(contieneDatosSensibles(texto)).toBe(false));
});

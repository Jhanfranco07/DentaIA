import { describe, expect, it } from "vitest";
import { explicarModulo, frasesParaVoz, guiaParaRuta, interpretarComandoDenti, presentarModulo, textoParaVoz } from "./guiaModulos";
import { SECCIONES_DENTI } from "./motor";

describe("guías de módulo", () => {
  it("cubre todas las secciones conocidas por Denti", () => {
    for (const ruta of Object.keys(SECCIONES_DENTI)) expect(guiaParaRuta(ruta)?.href).toBe(ruta);
  });
  it("elige el prefijo más largo", () => {
    expect(guiaParaRuta("/panel/odontologos/abc")?.titulo).toBe("Odontólogos");
    expect(guiaParaRuta("/panel")?.titulo).toBe("Mi panel");
    expect(guiaParaRuta("/desconocido")).toBeNull();
  });
  it("arma explicación numerada y presentación con oferta", () => {
    const guia = guiaParaRuta("/paciente/rutinas")!;
    expect(explicarModulo(guia)).toMatch(/^Estás en Mis rutinas\./);
    expect(explicarModulo(guia)).toContain("\n1. ");
    expect(presentarModulo(guia)).toMatch(/¿Quieres que te explique los pasos\?$/);
  });
});

describe("órdenes de Denti", () => {
  it("navega solo con un verbo de navegación", () => {
    expect(interpretarComandoDenti("Llévame a mis rutinas")).toMatchObject({ tipo: "navegar", guia: { href: "/paciente/rutinas" } });
    expect(interpretarComandoDenti("abre mis solicitudes")).toMatchObject({ tipo: "navegar", guia: { href: "/solicitudes" } });
    expect(interpretarComandoDenti("ve a mi perfil")).toMatchObject({ tipo: "navegar", guia: { href: "/cuenta" } });
    expect(interpretarComandoDenti("quiero ver mis fotografías")).toMatchObject({ tipo: "navegar", guia: { href: "/fotografias" } });
    expect(interpretarComandoDenti("llévame a preparar una foto")).toMatchObject({ tipo: "navegar", guia: { href: "/analisis" } });
    expect(interpretarComandoDenti("vamos a odontólogos")).toMatchObject({ tipo: "navegar", guia: { href: "/panel/odontologos" } });
    expect(interpretarComandoDenti("¿Cómo va mi rutina?")).toBeNull();
    expect(interpretarComandoDenti("¿Cuánto cuesta una cita?")).toBeNull();
  });
  it("reconoce explicar, ayuda, repetir y terminar", () => {
    expect(interpretarComandoDenti("Explícame esta página")).toEqual({ tipo: "explicar" });
    expect(interpretarComandoDenti("¿cómo funciona esta sección?")).toEqual({ tipo: "explicar" });
    expect(interpretarComandoDenti("¿qué hago aquí?")).toEqual({ tipo: "explicar" });
    expect(interpretarComandoDenti("¿Qué puedo decirte?")).toEqual({ tipo: "ayuda" });
    expect(interpretarComandoDenti("repítelo")).toEqual({ tipo: "repetir" });
    expect(interpretarComandoDenti("Adiós Denti")).toEqual({ tipo: "terminar" });
    expect(interpretarComandoDenti("gracias, eso es todo")).toEqual({ tipo: "terminar" });
  });
  it("distingue respuestas cortas de preguntas", () => {
    expect(interpretarComandoDenti("Sí, por favor")).toEqual({ tipo: "afirmar" });
    expect(interpretarComandoDenti("dale")).toEqual({ tipo: "afirmar" });
    expect(interpretarComandoDenti("ahora no")).toEqual({ tipo: "negar" });
    expect(interpretarComandoDenti("no me sangran las encías")).toBeNull();
  });
});

describe("texto para voz", () => {
  it("lee los pasos y quita símbolos", () => {
    expect(textoParaVoz("Hola.\n1. Cepilla\n2. Enjuaga →")).toBe("Hola. Paso 1: Cepilla. Paso 2: Enjuaga ,");
  });
  it("agrupa frases cortas sin pasar de un tamaño seguro", () => {
    const frases = frasesParaVoz("Uno. Dos. " + "Palabra larga ".repeat(20) + "fin.");
    expect(frases[0]).toBe("Uno. Dos.");
    expect(frases.every(f => f.length < 400)).toBe(true);
  });
});

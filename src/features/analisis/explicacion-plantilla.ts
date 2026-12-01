import { countReviewRegions, type SmileExplanation, type SmileResult } from "./smile-contract.ts";
import { regionConAmarillo } from "./explicacion-color.ts";

/** Explicación local por plantilla: no llama a servicios externos ni añade hallazgos al resultado técnico. */
export function fallbackExplanation(result: SmileResult): SmileExplanation {
  const review = countReviewRegions(result);
  const variations = result.regions.filter(regionConAmarillo).length;
  const lighting = result.regions.filter(region => region.evaluable && region.illumination_warning).length;
  return {
    summary: result.status === "not_evaluable"
      ? "No pude evaluar bien la tonalidad de tu sonrisa con esta foto. Prueba otra vez con luz natural, de frente y sin filtros."
      : variations
        ? `En esta foto, ${variations} ${variations === 1 ? "región dental muestra" : "regiones dentales muestran"} una tonalidad diferente al resto.`
        : `Pude revisar ${result.evaluable_regions} regiones dentales y ninguna mostró una diferencia de tonalidad por encima del umbral orientativo.`,
    observations: [
      ...(variations ? ["La imagen sugiere una diferencia de color visible; por sí sola no permite saber la causa ni confirmar un problema dental."] : []),
      ...(lighting ? [`La iluminación, las sombras o los reflejos podrían estar influyendo en ${lighting} ${lighting === 1 ? "región" : "regiones"}.`] : []),
      ...(!review ? ["Aun así, una fotografía no permite confirmar que todos los dientes estén sanos."] : []),
    ],
    recommendation: "Si esa diferencia también se nota en persona, ha cambiado recientemente o te preocupa, conviene que la revise un odontólogo.",
    disclaimer: "Orientación basada en una fotografía: no es un diagnóstico y las regiones detectadas no equivalen necesariamente a dientes afectados.",
    source: "template",
  };
}

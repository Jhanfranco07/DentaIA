import { crearIndiceBm25 } from "@/lib/busqueda/bm25";
import { GUIAS_BUCALES } from "./contenido";

const TERMINOS: Record<string, string> = {
  cepillado: "cepillarme cepillarse cepillado cepillo cepillar dientes",
  "dolor-dental": "dolor muela dolor muela dolor muela dolor de dientes",
};

export const buscarGuiasBucales = crearIndiceBm25(GUIAS_BUCALES, guia => [
  { texto: guia.titulo, peso: 3 },
  { texto: TERMINOS[guia.id] ?? "", peso: 3 },
  { texto: guia.descripcion, peso: 2 },
  { texto: guia.pasos.join(" "), peso: 1 },
  { texto: guia.consejo, peso: 1 },
]);

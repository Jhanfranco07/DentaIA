import "server-only";

import { authorizeVisionDemoRequest, consumeVisionAnalysisRequestLimit } from "@/features/autorizacion/vision-demo-server";
import { featureEnabled } from "@/features/planes/catalogo";
import { readEffectivePlan } from "@/features/planes/premium-server";
import { getAccessTokenFromRequest } from "@/lib/supabase/server-auth";
import { politicaEjecucion } from "./contrato";
import { configuracionMultimodelo } from "./configuracion";
import { consultarDisponibilidad, FUNCION_MULTIMODELO, solicitarAnalisis, type DependenciasMultimodelo } from "./manejador";
import { analizarConKidsMl, manifiestoModelos } from "./proveedor";
import { activePremiumResultConsent, signAndSavePremiumEvaluation } from "@/features/premium-vision/history-server";

const dependencias: DependenciasMultimodelo = {
  autenticar: authorizeVisionDemoRequest,
  tokenDe: getAccessTokenFromRequest,
  leerPlan: readEffectivePlan,
  funcionHabilitada: plan => featureEnabled(plan, FUNCION_MULTIMODELO),
  configuracion: () => configuracionMultimodelo(process.env),
  // Comparte el limitador de análisis de imágenes existente (Smile): un único presupuesto por paciente.
  consumirLimite: consumeVisionAnalysisRequestLimit,
  analizar: (cfg, imagen) => analizarConKidsMl(cfg, { bytes: imagen.bytes, info: { mime: imagen.mime, ancho: imagen.ancho, alto: imagen.alto } }),
  historial: { consentimientoResultados: activePremiumResultConsent, guardar: signAndSavePremiumEvaluation },
  async estadoServicio(cfg) {
    const manifiesto = await manifiestoModelos(cfg);
    if (!manifiesto) return "no_disponible";
    return politicaEjecucion(manifiesto) === "bloqueado" ? "no_aprobado" : "listo";
  },
};

export const disponibilidadMultimodelo = (request: Request) => consultarDisponibilidad(request, dependencias);
export const analisisMultimodelo = (request: Request) => solicitarAnalisis(request, dependencias);

"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import type { Plan } from "./catalogo";

/** Plan efectivo del paciente según el servidor. "desconocido" mientras carga o si no se pudo verificar. */
export type EstadoPlan = Plan | "desconocido";

export function usePlanPaciente(): EstadoPlan {
  const [plan, setPlan] = useState<EstadoPlan>("desconocido");
  useEffect(() => {
    let activo = true;
    (async () => {
      try {
        const { data } = await getSupabaseBrowserClient().auth.getSession();
        if (!data.session) return;
        const r = await fetch("/api/premium/status", {
          headers: { Authorization: `Bearer ${data.session.access_token}` }, cache: "no-store", signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) return;
        const cuerpo: unknown = await r.json();
        const valor = cuerpo && typeof cuerpo === "object" && "plan" in cuerpo ? cuerpo.plan : null;
        if (activo && (valor === "basic" || valor === "premium")) setPlan(valor);
      } catch { /* Se mantiene "desconocido": no se muestra ninguna oferta. */ }
    })();
    return () => { activo = false; };
  }, []);
  return plan;
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { AVISO_ACADEMICO, ETIQUETA_ACADEMICA } from "./academico";
import styles from "./directorio.module.css";

type Perfil = { id: string; name: string; specialty: string | null; district: string | null };

/** Directorio de demostración: perfiles ficticios que un administrador habilitó para la exposición. */
export default function DirectorioAcademico({ ids, basePerfil }: { ids: Set<string>; basePerfil: string }) {
  const [perfiles, setPerfiles] = useState<Perfil[]>([]);
  const clave = [...ids].sort().join(",");

  useEffect(() => {
    if (!clave) { setPerfiles([]); return; }
    const controller = new AbortController();
    void getSupabaseBrowserClient().from("dentists").select("id,name,specialty,district")
      .in("id", clave.split(",")).eq("is_demo", true).eq("is_active", true).order("name")
      .abortSignal(controller.signal)
      .then(({ data, error }) => { if (!controller.signal.aborted) setPerfiles(error ? [] : data ?? []); });
    return () => controller.abort();
  }, [clave]);

  if (!perfiles.length) return null;
  return <section className={styles.directorioAcademico} aria-labelledby="directorio-academico-titulo">
    <div>
      <span className={styles.ficticio}>{ETIQUETA_ACADEMICA}</span>
      <h2 id="directorio-academico-titulo">Directorio de demostración académica</h2>
      <p>{AVISO_ACADEMICO}</p>
    </div>
    <ul>{perfiles.map(p => <li key={p.id}>
      <div><strong>{p.name}</strong><span>{[p.specialty, p.district].filter(Boolean).join(" · ")}</span></div>
      <div className={styles.accionesTarjeta}>
        <Link href={`${basePerfil}/${encodeURIComponent(p.id)}`} className={styles.enlace}>Ver perfil <span aria-hidden="true">→</span></Link>
        <Link href={`/solicitudes?odontologo=${encodeURIComponent(p.id)}`} className={styles.solicitar}>Solicitar cita de práctica</Link>
      </div>
    </li>)}</ul>
  </section>;
}

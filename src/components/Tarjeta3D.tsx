"use client";

import { useRef, type ReactNode } from "react";
import styles from "./tarjeta-3d.module.css";

/**
 * Tarjeta que se inclina siguiendo el puntero, con un brillo que acompaña al movimiento.
 * Actualiza variables CSS por referencia (sin re-render) y no se mueve con movimiento reducido.
 */
export default function Tarjeta3D({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  function mover(evento: React.PointerEvent<HTMLDivElement>) {
    const nodo = ref.current;
    if (!nodo || evento.pointerType === "touch") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.a11yMovimiento === "true") return;
    const caja = nodo.getBoundingClientRect();
    const x = (evento.clientX - caja.left) / caja.width;
    const y = (evento.clientY - caja.top) / caja.height;
    nodo.style.setProperty("--ry", `${(x - .5) * 22}deg`);
    nodo.style.setProperty("--rx", `${(.5 - y) * 16}deg`);
    nodo.style.setProperty("--gx", `${x * 100}%`);
    nodo.style.setProperty("--gy", `${y * 100}%`);
  }
  function salir() {
    const nodo = ref.current;
    if (!nodo) return;
    for (const v of ["--rx", "--ry", "--gx", "--gy"]) nodo.style.removeProperty(v);
  }
  return <div className={styles.escena} onPointerMove={mover} onPointerLeave={salir} aria-hidden="true">
    <div ref={ref} className={`${styles.tarjeta} ${className}`}>
      {children}
      <span className={styles.brillo} />
    </div>
    <span className={styles.sombra} />
  </div>;
}

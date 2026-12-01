import styles from "@/components/escena-portal.module.css";

/** Se vuelve a montar en cada navegación: da a cada sección una entrada breve y escalonada. */
export default function EscenaPaciente({ children }: { children: React.ReactNode }) {
  return <div className={styles.escena}>{children}</div>;
}

// Arnés SQL de "compartir evaluaciones ligado a la cita" sobre PostgreSQL vacío.
// Uso: --sql (para psql en CI) o la ruta local de @electric-sql/pglite.
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const clinical = "docs/arquitectura/integracion_fase8/migraciones/";
const sql = [await read("supabase/tests/fixtures/di213-auth-storage.sql"), await read("supabase/tests/fixtures/citas-base.sql")];

for (const file of ["20261103235408_di36_dentalia_02_modelo_clinico.sql", "20261103235409_di36_dentalia_03_rpc_clinicos.sql"]) {
  const source = await read(clinical + file);
  // Solo QA desechable. La guarda de despliegue Fase 8 sigue intacta en el SQL original.
  const boundary = "END $fase8$;";
  const guard = source.indexOf(boundary);
  if (guard < 0) throw new Error("Guarda Fase 8 no reconocida.");
  sql.push("BEGIN;\n" + source.slice(guard + boundary.length));
}
sql.push(...await Promise.all([
  "supabase/migrations/20261117150501_smile_analysis_history_20261117042645.sql",
  "supabase/migrations/20261117150504_premium_subscriptions_20261117042647.sql",
  "supabase/migrations/20261122180000_dentist_contact_channels.sql",
  "supabase/migrations/20261122181000_solicitudes_reales_y_resenas.sql",
  "supabase/migrations/20261125061658_di213_odontograma.sql",
  "supabase/migrations/20261125102804_di214_premium_evaluation_history.sql",
  "supabase/migrations/20261201150000_smile_history_persistence.sql",
  // PR #129: revisión Premium en el odontograma; se aplica en su orden si está en el árbol.
  "supabase/migrations/20261201153000_clinical_odontogram_premium_review.sql",
  "supabase/migrations/20261202100000_appointment_shared_evaluations.sql",
  "supabase/tests/appointment_shared_evaluations.sql",
].filter(path => !path.includes("20261201153000") || existsSync(new URL(path, root))).map(read)));

const target = process.argv[2];
if (target === "--sql") {
  process.stdout.write(sql.join("\n"));
} else {
  if (!target) throw new Error("Indica --sql o la ruta local del paquete @electric-sql/pglite.");
  const dist = join(resolve(target), "dist");
  const { PGlite } = await import(pathToFileURL(join(dist, "index.js")));
  const { btree_gist } = await import(pathToFileURL(join(dist, "contrib", "btree_gist.js")));
  const { pgcrypto } = await import(pathToFileURL(join(dist, "contrib", "pgcrypto.js")));
  const db = new PGlite({ username: "postgres", extensions: { btree_gist, pgcrypto } });
  try {
    for (const [index, statement] of sql.entries()) {
      try { await db.exec(statement); } catch (error) { error.message = `[bloque ${index}] ` + error.message; throw error; }
    }
    console.log("Citas SQL/RLS: correcto");
  } catch (error) {
    console.error(error.code, error.message, error.detail ?? "", error.where ?? "");
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}

// Arnés SQL de la modalidad académica (20261203090000) sobre PostgreSQL vacío.
// Compone el arnés de citas (#130) y el de perfiles (#131), aplica la migración nueva y ejecuta
// las pruebas de #130, #131 y la modalidad académica. Uso: node scripts/qa-modo-academico-postgres.mjs --sql | psql
import { readFile } from "node:fs/promises";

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
  "supabase/migrations/20261201153000_clinical_odontogram_premium_review.sql",
  "supabase/migrations/20261202100000_appointment_shared_evaluations.sql",
  "supabase/tests/fixtures/admin-workflows-stub.sql",
  "supabase/migrations/20261202120000_dentist_real_profiles.sql",
  "supabase/migrations/20261203090000_academic_demo_mode.sql",
  "supabase/migrations/20261203100000_storage_photo_read_only.sql",
  "supabase/migrations/20261203110000_storage_photo_info_operation.sql",
  // Regresión: las pruebas de citas reales y perfiles reales siguen pasando tras la migración.
  "supabase/tests/appointment_shared_evaluations.sql",
  "supabase/tests/dentist_real_profiles.sql",
  "supabase/tests/academic_demo_mode.sql",
].map(read)));

if (process.argv[2] !== "--sql") throw new Error("Uso: node scripts/qa-modo-academico-postgres.mjs --sql | psql -v ON_ERROR_STOP=1");
process.stdout.write(sql.join("\n"));

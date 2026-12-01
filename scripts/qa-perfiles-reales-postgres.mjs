// Arnés SQL de perfiles de odontólogos reales sobre PostgreSQL vacío (--sql para psql o ruta de PGlite).
import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const clinical = "docs/arquitectura/integracion_fase8/migraciones/";
const real = process.argv.includes('--real-sql');
const sql = [await read("supabase/tests/fixtures/di213-auth-storage.sql")];
if (real) {
  sql.push(`DROP TABLE public.dentists, public.profiles, public.premium_subscriptions, public.patient_consents, public.dental_photos;
    ALTER TABLE auth.users ADD COLUMN email text;
    ALTER TABLE auth.sessions ADD COLUMN aal text, ADD COLUMN factor_id uuid;
    CREATE TABLE auth.mfa_factors (id uuid PRIMARY KEY, user_id uuid, status text, factor_type text);
    CREATE TABLE auth.mfa_amr_claims (session_id uuid, authentication_method text, updated_at timestamptz);`);
  sql.push(await read('supabase/migrations/20261025150315_dentaia_mvp_independent_modules.sql'));
} else sql.push(await read("supabase/tests/fixtures/citas-base.sql"));
const source = await read(clinical + "20261103235408_di36_dentalia_02_modelo_clinico.sql");
const boundary = "END $fase8$;";
const guard = source.indexOf(boundary);
if (guard < 0) throw new Error("Guarda Fase 8 no reconocida.");
sql.push("BEGIN;\n" + source.slice(guard + boundary.length));
sql.push(...await Promise.all([
  ...(real ? [
    'supabase/migrations/20261105210643_add_dentist_locations_and_reviews.sql',
    'supabase/migrations/20261105220152_admin_workflows_clinics_and_reviews.sql',
    'supabase/migrations/20261122180000_dentist_contact_channels.sql',
    'supabase/migrations/20261122181000_solicitudes_reales_y_resenas.sql',
  ] : ["supabase/tests/fixtures/admin-workflows-stub.sql"]),
  "supabase/migrations/20261202120000_dentist_real_profiles.sql",
  "supabase/tests/dentist_real_profiles.sql",
].map(read)));

const target = process.argv[2];
if (target === "--sql" || real) process.stdout.write(sql.join("\n"));
else {
  if (!target) throw new Error("Indica --sql o la ruta local del paquete @electric-sql/pglite.");
  const dist = join(resolve(target), "dist");
  const { PGlite } = await import(pathToFileURL(join(dist, "index.js")));
  const { btree_gist } = await import(pathToFileURL(join(dist, "contrib", "btree_gist.js")));
  const { pgcrypto } = await import(pathToFileURL(join(dist, "contrib", "pgcrypto.js")));
  const db = new PGlite({ username: "postgres", extensions: { btree_gist, pgcrypto } });
  try {
    for (const [i, statement] of sql.entries()) {
      try { await db.exec(statement); } catch (e) { e.message = `[bloque ${i}] ` + e.message; throw e; }
    }
    console.log("Perfiles reales SQL: correcto");
  } catch (error) { console.error(error.code, error.message); process.exitCode = 1; }
  finally { await db.close(); }
}

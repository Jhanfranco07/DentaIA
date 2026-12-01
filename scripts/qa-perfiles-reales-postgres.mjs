// Arnés SQL de perfiles de odontólogos reales sobre PostgreSQL vacío (--sql para psql o ruta de PGlite).
import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const clinical = "docs/arquitectura/integracion_fase8/migraciones/";
const sql = [await read("supabase/tests/fixtures/di213-auth-storage.sql"), await read("supabase/tests/fixtures/citas-base.sql")];
const source = await read(clinical + "20261103235408_di36_dentalia_02_modelo_clinico.sql");
const boundary = "END $fase8$;";
const guard = source.indexOf(boundary);
if (guard < 0) throw new Error("Guarda Fase 8 no reconocida.");
sql.push("BEGIN;\n" + source.slice(guard + boundary.length));
sql.push(...await Promise.all([
  "supabase/tests/fixtures/admin-workflows-stub.sql",
  "supabase/migrations/20261202120000_dentist_real_profiles.sql",
  "supabase/tests/dentist_real_profiles.sql",
].map(read)));

const target = process.argv[2];
if (target === "--sql") process.stdout.write(sql.join("\n"));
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

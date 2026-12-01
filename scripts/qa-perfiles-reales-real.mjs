// PostgreSQL real + PostGIS + funciones administrativas originales. Solo BD nueva desechable.
// node scripts/qa-perfiles-reales-real.mjs [--docker nombre-del-contenedor]
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const container = process.argv[2] === '--docker' ? process.argv[3] : null;
if (container && !/^[a-zA-Z0-9_-]+$/.test(container)) throw new Error('Contenedor inválido');
const database = `dentaia_pr131_${Date.now()}`;
function command(bin, args, input) {
  const result = container
    ? spawnSync('docker', ['exec', ...(input ? ['-i'] : []), container, bin, '-U', 'postgres', ...args], { input, encoding: 'utf8', maxBuffer: 16e6 })
    : spawnSync(bin, args, { input, encoding: 'utf8', maxBuffer: 16e6 });
  if (result.error) throw result.error;
  return result;
}
function query(sql, expectedError) {
  const r = command('psql', ['-X', '-d', database, '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'], sql);
  if (expectedError ? r.status === 0 || !r.stderr.includes(expectedError) : r.status !== 0) {
    throw new Error(`Resultado PostgreSQL inesperado: ${r.stderr}\n${r.stdout.slice(-2500)}`);
  }
  return r;
}
const created = command('createdb', [database]);
if (created.status !== 0) throw new Error(created.stderr);
console.log(`BD QA aislada: ${database}`);
const assembled = spawnSync(process.execPath, ['scripts/qa-perfiles-reales-postgres.mjs', '--real-sql'], { encoding: 'utf8', maxBuffer: 16e6 });
if (assembled.status !== 0) throw new Error(assembled.stderr);
// Persistir únicamente las identidades sintéticas en ESTA base nueva permite probar COMMIT real.
query(assembled.stdout.replace(/rollback;\s*$/i, 'commit;'));
console.log('PASS: registro, verificación, membresía, MFA original, idempotencia, auditoría y PostGIS');
const invalid = `begin; insert into public.dentists (slug,name,specialty,district,consultation_price,initials,avatar_color,description,is_demo,is_active)
  values ('qa-commit-invalid','QA inválido','General','Lima',null,'QA','#000','Sintético',false,true); commit;`;
query(invalid, '23514');
console.log('PASS: COMMIT real rechaza perfil inseguro (23514)');
const activate = `begin;
select set_config('request.jwt.claims', jsonb_build_object('sub',public.qa_pr_id(1),'role','authenticated','aal','aal2',
  'session_id',public.qa_pr_id(111),'exp',extract(epoch from now()+interval '1 hour')::bigint)::text,true);
set local role authenticated;
do $$ declare r jsonb; begin
 r := public.qa_pr_call('habilitar', jsonb_build_object('professionalId',
   (public.qa_pr_call('listar',null,201)->'profesionales'->0->>'professionalId')), 202);
 if r->>'ok' is distinct from 'true' then raise exception 'QA_ACTIVACION: %',r; end if;
end $$;
commit;`;
query(activate);
console.log('PASS: COMMIT real acepta perfil elegible');
const transient = invalid.replace("'qa-commit-invalid'", "'qa-transient'").replace('commit;', "update public.dentists set is_active=false where slug='qa-transient'; commit;");
query(transient);
console.log('PASS: el guardián consulta el estado final, no NEW de un evento diferido anterior');

// Dos conexiones reales: mantener la invalidación sin COMMIT, observar al INSERT
// esperando un bloqueo y, solo entonces, confirmar la invalidación.
function connection(sql, keepOpen = false) {
  const args = ['-X','-d',database,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
  const child = container ? spawn('docker',['exec','-i',container,'psql','-U','postgres',...args]) : spawn('psql',args);
  let output = '', error = '', readyResolve;
  const ready = new Promise(resolve => { readyResolve = resolve; });
  child.stdout.on('data', chunk => { output += chunk; if (output.includes('QA_LOCKED')) readyResolve(); });
  child.stderr.on('data', chunk => { error += chunk; });
  const done = new Promise((resolve,reject) => { child.on('error',reject); child.on('close',status => resolve({ status, output, error })); });
  child.stdin.write(sql+'\n'); if (!keepOpen) child.stdin.end();
  return { child, ready, done };
}
const appointment = `insert into public.appointment_requests (user_id,dentist_id,contact_name,contact_email,preferred_date,is_demo)
  select public.qa_pr_id(3),dentist_id,'Paciente QA','qa@example.test',current_date+1,false
  from clinical.professional_accounts where user_id=public.qa_pr_id(2);`;
for (const [name, change, restore] of [
  ['revocación', "update clinical.clinic_memberships set status='inactive'", "update clinical.clinic_memberships set status='active'"],
  ['suspensión', "update clinical.professional_accounts set status='suspended'", "update clinical.professional_accounts set status='verified'"],
  ['bloqueo de cuenta', "update auth.users set banned_until=now()+interval '1 hour' where id=public.qa_pr_id(2)", "update auth.users set banned_until=null where id=public.qa_pr_id(2)"],
  ['pérdida del rol', "update auth.users set raw_app_meta_data=jsonb_set(raw_app_meta_data,'{dentaia,roles}','[]') where id=public.qa_pr_id(2)", "update auth.users set raw_app_meta_data=jsonb_set(raw_app_meta_data,'{dentaia,roles}','[\"odontologo\"]') where id=public.qa_pr_id(2)"],
  ['clínica inactiva', "update clinical.clinics set status='inactive'", "update clinical.clinics set status='active'"],
]) {
  const writer = connection(`begin; ${change}; select 'QA_LOCKED';`, true);
  let reader;
  try {
    await Promise.race([writer.ready, writer.done.then(() => { throw new Error('Escritor terminó antes del bloqueo'); }), new Promise((_,reject) => setTimeout(() => reject(new Error('Timeout de escritor')),5000))]);
    reader = connection(`set application_name='dentaia_pr131_appointment'; set lock_timeout='8s'; ${appointment}`);
    let waiting = false;
    for (let i=0; i<30; i++) {
      const state = query("select exists(select 1 from pg_stat_activity where datname=current_database() and application_name='dentaia_pr131_appointment' and wait_event_type='Lock') as esperando;");
      if (/\n\s*t\s*\n/.test(state.stdout)) { waiting=true; break; }
      await new Promise(resolve => setTimeout(resolve,50));
    }
    if (!waiting) throw new Error(`No se observó bloqueo concurrente: ${name}`);
    writer.child.stdin.end('commit;\n');
    const written = await writer.done, read = await reader.done;
    if (written.status !== 0 || read.status === 0 || !read.error.includes('PROFESIONAL_NO_ELEGIBLE')) throw new Error(`Carrera insegura: ${name}; ${read.error}`);
    query(restore+';');
    console.log(`PASS: cita concurrente bloqueada y rechazada tras ${name}`);
  } finally {
    if (!writer.child.stdin.writableEnded) writer.child.stdin.end('rollback;\n');
    await writer.done;
    if (reader) await reader.done;
  }
}
query(`create or replace function public.dentist_real_profile_guard() returns trigger language plpgsql security definer set search_path='' as $$ begin return null; end $$;`);
const mutated = query(invalid);
if (mutated.status !== 0) throw new Error('Mutación no ejercitada');
console.log('PASS: mutación sin guardián acepta COMMIT inseguro; el control anterior detecta la vulnerabilidad');
// Restaura el guardián exacto en esta BD QA para facilitar inspección posterior.
const migration = readFileSync('supabase/migrations/20261202120000_dentist_real_profiles.sql', 'utf8');
const guard = migration.match(/create function public\.dentist_real_profile_guard\(\)[\s\S]*?\n\$\$;/)?.[0];
if (!guard) throw new Error('Guardián no encontrado');
query(guard.replace('create function', 'create or replace function'));
console.log('Perfiles reales PostgreSQL/PostGIS: correcto. BD sintética conservada para inspección.');

-- Modalidad académica (20261203090000). Lo ejecuta scripts/qa-modo-academico-postgres.mjs sobre
-- PostgreSQL vacío. Termina en ROLLBACK: no deja datos. Usa la configuración clínica REAL de la migración.
begin;

create function public.qa_ac_id(n integer) returns uuid language sql immutable as $$ select ('7e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function public.qa_ac_actor(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', public.qa_ac_id(n), 'session_id', public.qa_ac_id(n + 100),
    'role', 'authenticated', 'aal', 'aal2', 'exp', extract(epoch from clock_timestamp())::bigint + 3600)::text, true)
$$;
create function public.qa_ac_call(op text, args jsonb, req integer) returns jsonb language sql as $$
  select public.dentaia_manage_academic_demo_v1(case when req is null then null else public.qa_ac_id(req) end, op, args)
$$;
-- Ejecuta una sentencia que debe fallar con el SQLSTATE indicado.
create function public.qa_ac_falla(statement text, estado text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'QA_AC: se esperaba % en: %', estado, statement;
exception when others then
  if sqlstate is distinct from estado then raise exception 'QA_AC: % (%) en lugar de % en: %', sqlerrm, sqlstate, estado, statement; end if;
end $$;
grant execute on function public.qa_ac_id(integer), public.qa_ac_actor(integer), public.qa_ac_call(text, jsonb, integer),
  public.qa_ac_falla(text, text) to authenticated;

-- 1 admin, 2 odontólogo académico A, 3 paciente académico, 4 paciente real, 5 paciente académico B,
-- 6 odontólogo académico B, 7 odontólogo con cuenta real y perfil demo.
insert into auth.users (id, aud, is_anonymous, confirmed_at, raw_app_meta_data)
select public.qa_ac_id(n), 'authenticated', false, now(),
  jsonb_build_object('dentaia', jsonb_build_object('version', 1, 'estado', 'activo', 'roles', jsonb_build_array(rol)))
  || case when academica then '{"dentaia_development":{"dataset":"fase8-synthetic-v1"}}'::jsonb else '{}'::jsonb end
from (values (1, 'superusuario', true), (2, 'odontologo', true), (3, 'paciente', true), (4, 'paciente', false),
  (5, 'paciente', true), (6, 'odontologo', true), (7, 'odontologo', false)) f(n, rol, academica);
update auth.users set email = 'qa-ac' || right(id::text, 2) || '@example.test' where id::text like '7e000000-%';
insert into auth.sessions (id, user_id) select public.qa_ac_id(n + 100), public.qa_ac_id(n) from generate_series(2, 7) n;
insert into auth.mfa_factors (id, user_id, status, factor_type) values (public.qa_ac_id(90), public.qa_ac_id(1), 'verified', 'totp');
insert into auth.sessions (id, user_id, not_after, aal, factor_id) values (public.qa_ac_id(101), public.qa_ac_id(1), now() + interval '1 hour', 'aal2', public.qa_ac_id(90));
insert into auth.mfa_amr_claims (session_id, authentication_method, updated_at) values (public.qa_ac_id(101), 'totp', clock_timestamp());

insert into public.dentists (id, slug, name, specialty, district, initials, avatar_color, description, is_demo, is_active) values
  (public.qa_ac_id(11), 'qa-ac-a', 'Odontólogo Demo A', 'General', 'Lima', 'OA', '#000', 'Ficticio', true, false),
  (public.qa_ac_id(12), 'qa-ac-ilustrativo', 'Perfil ilustrativo', 'General', 'Lima', 'PI', '#000', 'Ficticio', true, true),
  (public.qa_ac_id(14), 'qa-ac-b', 'Odontólogo Demo B', 'General', 'Lima', 'OB', '#000', 'Ficticio', true, false),
  (public.qa_ac_id(15), 'qa-ac-real', 'Demo de cuenta real', 'General', 'Lima', 'DR', '#000', 'Ficticio', true, false);
insert into clinical.clinics (id, name) values (public.qa_ac_id(20), 'Clínica Demo A - FICTICIA'), (public.qa_ac_id(19), 'Clínica Demo B - FICTICIA');
insert into clinical.professional_accounts (id, user_id, dentist_id) values
  (public.qa_ac_id(21), public.qa_ac_id(2), public.qa_ac_id(11)), (public.qa_ac_id(22), public.qa_ac_id(6), public.qa_ac_id(14)),
  (public.qa_ac_id(23), public.qa_ac_id(7), public.qa_ac_id(15));
insert into clinical.professional_verifications (professional_id, reviewed_by, decision, reference, reason)
select id, public.qa_ac_id(1), 'approved', 'FASE8-DEMO-SIN-VALIDEZ-CLINICA', 'Cuenta sintética' from clinical.professional_accounts where id::text like '7e000000-%';
update clinical.professional_accounts set status = 'verified' where id::text like '7e000000-%';
insert into clinical.clinic_memberships (id, clinic_id, professional_id, valid_from) values
  (public.qa_ac_id(24), public.qa_ac_id(20), public.qa_ac_id(21), now() - interval '10 days'),
  (public.qa_ac_id(25), public.qa_ac_id(19), public.qa_ac_id(22), now() - interval '10 days'),
  (public.qa_ac_id(26), public.qa_ac_id(20), public.qa_ac_id(23), now() - interval '10 days');

insert into public.smile_analysis_consents (id, patient_id, consent_version) values (public.qa_ac_id(30), public.qa_ac_id(3), 'smile-storage.v1');
insert into public.smile_analyses (id, patient_id, consent_id, engine_version, status, technical_result, original_object_path, overlay_object_path)
values (public.qa_ac_id(31), public.qa_ac_id(3), public.qa_ac_id(30), 'Smile V17 · teeth-4coz7/1', 'completed',
  '{"result":{"status":"evaluable","regions":[{"region_id":3,"level":"Leve","evaluable":true}],"limitations":["Orientativo"]}}',
  public.qa_ac_id(3)::text || '/' || public.qa_ac_id(31)::text || '/original.jpg', null);
insert into storage.objects (bucket_id, name) values ('smile-analysis-private', public.qa_ac_id(3)::text || '/' || public.qa_ac_id(31)::text || '/original.jpg');

-- Igual que Production: el paciente puede actualizar solo `status` de sus filas y solo a 'cancelled'.
grant update (status) on public.appointment_requests to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'appointment_requests' and policyname = 'requests_cancel') then
    create policy requests_cancel on public.appointment_requests for update to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and status = 'cancelled');
  end if;
end $$;

-- Privilegios: predicados internos no expuestos; listado público de perfiles académicos sí.
do $$ begin
  if has_function_privilege('authenticated', 'public.dentaia_cuenta_academica(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.dentaia_manage_academic_demo_v1(uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('service_role', 'public.dentaia_manage_academic_demo_v1(uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'clinical_service.academic_environment_ok()', 'EXECUTE')
    or has_function_privilege('authenticated', 'clinical_service.configuration()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.appointment_academic_guard()', 'EXECUTE')
    or not has_function_privilege('anon', 'public.dentaia_odontologos_academicos()', 'EXECUTE') then
    raise exception 'QA_AC: privilegios inesperados';
  end if;
end $$;

set local role authenticated;

-- Perfil inactivo: no admite solicitudes ni aparece como académico.
select public.qa_ac_actor(3);
select public.qa_ac_falla(format($q$insert into public.appointment_requests (user_id, dentist_id, contact_name, contact_email, preferred_date, status, is_demo)
  values (%L, %L, 'Paciente A', 'a@qa.test', current_date, 'requested', true)$q$, public.qa_ac_id(3), public.qa_ac_id(11)), '42501');
do $$ begin if cardinality(public.dentaia_odontologos_academicos()) <> 0 then raise exception 'QA_AC: académico antes de habilitar'; end if; end $$;

-- Sin rol administrador ni MFA reciente: 403.
do $$ begin if public.qa_ac_call('listar', '{}', null)->>'status' is distinct from '403' then raise exception 'QA_AC: paciente administra'; end if; end $$;
select public.qa_ac_actor(1);
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || jsonb_build_object('aal', 'aal1'))::text, true);
do $$ begin if public.qa_ac_call('listar', '{}', null)->>'status' is distinct from '403' then raise exception 'QA_AC: AAL1 administra'; end if; end $$;

-- Administrador con MFA: listar, habilitar (idempotente) y rechazos.
select public.qa_ac_actor(1);
do $$ declare r jsonb := public.qa_ac_call('listar', '{}', null); perfil jsonb;
begin
  select p into perfil from jsonb_array_elements(r->'perfiles') p where p->>'professionalId' = public.qa_ac_id(21)::text;
  if perfil->>'elegible' is distinct from 'true' or perfil->>'habilitado' is distinct from 'false' then raise exception 'QA_AC: listado %', r; end if;
  if public.qa_ac_call('habilitar', jsonb_build_object('professionalId', public.qa_ac_id(21)), 1)->>'codigo' is distinct from 'PERFIL_DEMO_HABILITADO'
    or public.qa_ac_call('habilitar', jsonb_build_object('professionalId', public.qa_ac_id(21)), 1)->>'codigo' is distinct from 'PERFIL_DEMO_HABILITADO'
    or public.qa_ac_call('desactivar', jsonb_build_object('professionalId', public.qa_ac_id(21)), 1)->>'codigo' is distinct from 'SOLICITUD_REUTILIZADA'
    or public.qa_ac_call('habilitar', jsonb_build_object('professionalId', public.qa_ac_id(22)), 2)->>'codigo' is distinct from 'PERFIL_DEMO_HABILITADO'
    or public.qa_ac_call('habilitar', jsonb_build_object('professionalId', public.qa_ac_id(23)), 3)->>'codigo' is distinct from 'CUENTA_NO_ACADEMICA'
    or public.qa_ac_call('habilitar', jsonb_build_object('professionalId', public.qa_ac_id(21), 'extra', 'x'), 4)->>'codigo' is distinct from 'DATOS_INVALIDOS'
    or public.qa_ac_call('borrar', jsonb_build_object('professionalId', public.qa_ac_id(21)), 5)->>'codigo' is distinct from 'OPERACION_INVALIDA' then
    raise exception 'QA_AC: activación administrativa incorrecta';
  end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.dentists where id = public.qa_ac_id(11) and is_demo and is_active)
    or exists (select 1 from public.dentists where id = public.qa_ac_id(15) and is_active)
    or (select count(*) from dentaia_admin_workflows.audit_events where operation = 'academic_demo_enable') <> 2 then
    raise exception 'QA_AC: estado tras activar';
  end if;
end $$;
set local role authenticated;

-- Aislamiento al solicitar: paciente real rechazado, cuenta académica sin citas reales ni falsas "reales".
select public.qa_ac_actor(4);
select public.qa_ac_falla(format($q$insert into public.appointment_requests (user_id, dentist_id, contact_name, contact_email, preferred_date, status, is_demo)
  values (%L, %L, 'Real', 'r@qa.test', current_date, 'requested', true)$q$, public.qa_ac_id(4), public.qa_ac_id(11)), '23514');
select public.qa_ac_actor(3);
select public.qa_ac_falla(format($q$insert into public.appointment_requests (user_id, dentist_id, contact_name, contact_email, preferred_date, status, is_demo)
  values (%L, %L, 'Paciente A', 'a@qa.test', current_date, 'requested', false)$q$, public.qa_ac_id(3), public.qa_ac_id(11)), '23514');
insert into public.appointment_requests (id, user_id, dentist_id, contact_name, contact_email, preferred_date, status, is_demo) values
  (public.qa_ac_id(50), public.qa_ac_id(3), public.qa_ac_id(11), 'Paciente A', 'a@qa.test', (now() at time zone 'America/Lima')::date, 'requested', true),
  (public.qa_ac_id(51), public.qa_ac_id(3), public.qa_ac_id(11), 'Paciente A', 'a@qa.test', (now() at time zone 'America/Lima')::date + 2, 'requested', true),
  (public.qa_ac_id(52), public.qa_ac_id(3), public.qa_ac_id(11), 'Paciente A', 'a@qa.test', (now() at time zone 'America/Lima')::date + 3, 'requested', true),
  (public.qa_ac_id(53), public.qa_ac_id(3), public.qa_ac_id(12), 'Paciente A', 'a@qa.test', (now() at time zone 'America/Lima')::date + 1, 'requested', true);
select public.qa_ac_actor(5);
insert into public.appointment_requests (id, user_id, dentist_id, contact_name, contact_email, preferred_date, status, is_demo) values
  (public.qa_ac_id(54), public.qa_ac_id(5), public.qa_ac_id(14), 'Paciente B', 'b@qa.test', (now() at time zone 'America/Lima')::date, 'requested', true);

-- Adjuntar con consentimiento: solo citas académicas propias; nunca al perfil ilustrativo sin cuenta.
select public.qa_ac_actor(3);
do $$ begin
  if public.share_evaluations_with_appointment(public.qa_ac_id(50), jsonb_build_array(jsonb_build_object('kind','smile','id',public.qa_ac_id(31))), true) is distinct from 1 then
    raise exception 'QA_AC: adjuntar falló';
  end if;
end $$;
select public.qa_ac_falla(format($q$select public.share_evaluations_with_appointment(%L, '[{"kind":"smile","id":"%s"}]', false)$q$, public.qa_ac_id(51), public.qa_ac_id(31)), '22023');
select public.qa_ac_falla(format($q$select public.share_evaluations_with_appointment(%L, '[{"kind":"smile","id":"%s"}]', true)$q$, public.qa_ac_id(53), public.qa_ac_id(31)), '42501');
-- El paciente no puede autoconfirmar su cita.
select public.qa_ac_falla(format($q$update public.appointment_requests set status = 'confirmed' where id = %L$q$, public.qa_ac_id(50)), '42501');

-- Odontólogo A: ve solo sus citas académicas; el odontólogo B no ve las ajenas.
select public.qa_ac_actor(2);
do $$ begin
  if (select count(*) from public.appointment_requests where dentist_id = public.qa_ac_id(11)) <> 3
    or exists (select 1 from public.appointment_requests where id in (public.qa_ac_id(53), public.qa_ac_id(54))) then
    raise exception 'QA_AC: visibilidad del odontólogo A';
  end if;
  if (public.appointment_share_counts_for_professional(public.qa_ac_id(11))->>public.qa_ac_id(50)::text)::integer is distinct from 1 then raise exception 'QA_AC: recuento'; end if;
  if (public.appointment_evaluations_for_professional(public.qa_ac_id(50))->>'visible') is distinct from 'false' then raise exception 'QA_AC: visible antes de confirmar'; end if;
end $$;
select public.qa_ac_falla(format($q$select public.gestionar_cita_profesional(%L, 'confirmar')$q$, public.qa_ac_id(54)), '42501');
select public.qa_ac_falla(format($q$select public.gestionar_cita_profesional(%L, 'confirmar')$q$, public.qa_ac_id(53)), '42501');
select public.qa_ac_actor(6);
do $$ begin if exists (select 1 from public.appointment_requests where dentist_id = public.qa_ac_id(11)) then raise exception 'QA_AC: B ve citas de A'; end if; end $$;
select public.qa_ac_falla(format('select public.appointment_evaluations_for_professional(%L)', public.qa_ac_id(50)), '42501');
select public.qa_ac_falla(format('select public.appointment_share_counts_for_professional(%L)', public.qa_ac_id(11)), '42501');
select public.qa_ac_falla(format($q$select public.gestionar_cita_profesional(%L, 'confirmar')$q$, public.qa_ac_id(50)), '42501');

-- Confirmar, rechazar y cancelar.
select public.qa_ac_actor(2);
select public.gestionar_cita_profesional(public.qa_ac_id(50), 'confirmar');
select public.gestionar_cita_profesional(public.qa_ac_id(52), 'rechazar');
select public.qa_ac_falla(format($q$select public.gestionar_cita_profesional(%L, 'confirmar')$q$, public.qa_ac_id(52)), '22023');
select set_config('storage.operation', 'object.get_authenticated', true);
do $$ begin
  if coalesce(jsonb_array_length(public.appointment_evaluations_for_professional(public.qa_ac_id(50))->'items'), -1) <> 1 then raise exception 'QA_AC: confirmada sin evaluación'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_AC: foto no disponible'; end if;
end $$;
select public.qa_ac_actor(6);
do $$ begin if exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_AC: foto visible para B'; end if; end $$;
select public.qa_ac_actor(3);
do $$ begin if public.cancelar_cita_paciente(public.qa_ac_id(51)) is not true then raise exception 'QA_AC: cancelar'; end if; end $$;
select public.qa_ac_falla(format('select public.cancelar_cita_paciente(%L)', public.qa_ac_id(52)), '42501');
-- La cancelación directa de una cita ya rechazada viola la transición.
select public.qa_ac_falla(format($q$update public.appointment_requests set status = 'cancelled' where id = %L$q$, public.qa_ac_id(52)), '23514');
-- El perfil ilustrativo sin cuenta no avanza aunque se cancele bien.
do $$ begin if public.cancelar_cita_paciente(public.qa_ac_id(53)) is not true then raise exception 'QA_AC: cancelar ilustrativo'; end if; end $$;

-- Atender: atención DI-36 con la configuración académica real y odontograma.
select public.qa_ac_actor(2);
do $$ declare r jsonb := public.gestionar_cita_profesional(public.qa_ac_id(50), 'completar');
begin
  if r->>'estado' is distinct from 'completed' or r->'expediente'->>'linked' is distinct from 'true' then raise exception 'QA_AC: atención no vinculada %', r; end if;
end $$;
set constraints all immediate;
reset role;
select set_config('qa.record', (select id::text from clinical.patient_records where user_id = public.qa_ac_id(3)), true);
do $$ begin
  if current_setting('qa.record', true) is null
    or not exists (select 1 from clinical.clinical_access_grants where membership_id = public.qa_ac_id(24) and revoked_at is null)
    or not exists (select 1 from public.smile_analysis_access_grants where analysis_id = public.qa_ac_id(31) and professional_id = public.qa_ac_id(21) and revoked_at is null) then
    raise exception 'QA_AC: expediente incompleto';
  end if;
end $$;
-- Storage evalúa las políticas en una transacción de solo lectura: con el permiso clínico ya creado, la
-- política del odontograma no debe bloquear filas ni escribir (antes fallaba y ocultaba la foto de la cita).
set local role authenticated;
select public.qa_ac_actor(2);
select set_config('storage.operation', 'object.get_authenticated', true);
savepoint qa_ac_lectura;
set local transaction_read_only = on;
do $$ begin
  if not exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_AC: foto oculta tras atender'; end if;
  if clinical_service.odontogram_photo_allowed(public.qa_ac_id(3)::text || '/' || public.qa_ac_id(31)::text || '/original.jpg') is not true then
    raise exception 'QA_AC: foto del odontograma denegada';
  end if;
end $$;
-- Storage 1.100.x atiende GET /object/authenticated como object.get_authenticated_info (20261203110000).
select set_config('storage.operation', 'object.get_authenticated_info', true);
do $$ begin
  if not exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_AC: foto oculta con get_authenticated_info'; end if;
end $$;
-- Ninguna otra operación abre la foto al profesional.
select set_config('storage.operation', 'object.list', true);
do $$ begin
  if exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_AC: foto visible con otra operación'; end if;
end $$;
select set_config('storage.operation', 'object.get_authenticated_info', true);
select public.qa_ac_actor(6);
do $$ begin if exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_AC: foto visible para B tras atender'; end if; end $$;
rollback to savepoint qa_ac_lectura;
reset role;
-- Entorno clínico: habilitado para cuentas académicas, cerrado para cuentas reales y anónimos.
select public.qa_ac_actor(2);
do $$ begin if clinical_service.configuration()->>'enabled' is distinct from 'true' then raise exception 'QA_AC: entorno académico cerrado'; end if; end $$;
select public.qa_ac_actor(4);
do $$ begin if clinical_service.configuration()->>'enabled' is distinct from 'false' then raise exception 'QA_AC: entorno abierto a cuenta real'; end if; end $$;
select set_config('request.jwt.claims', '', true);
do $$ begin if clinical_service.configuration()->>'enabled' is distinct from 'false' then raise exception 'QA_AC: entorno abierto sin sesión'; end if; end $$;
set local role authenticated;
select public.qa_ac_actor(2);
do $$ declare chart jsonb := public.access_clinical_odontogram(current_setting('qa.record')::uuid, public.qa_ac_id(24));
begin
  if (chart->>'status')::integer is distinct from 200
    or not exists (select 1 from jsonb_array_elements(chart->'data'->'analyses') a where a->>'id' = public.qa_ac_id(31)::text) then
    raise exception 'QA_AC: odontograma académico %', chart;
  end if;
end $$;
select public.qa_ac_actor(6);
do $$ begin
  if (public.access_clinical_odontogram(current_setting('qa.record')::uuid, public.qa_ac_id(25))->>'status')::integer = 200 then
    raise exception 'QA_AC: odontograma ajeno visible';
  end if;
end $$;

-- Contaminación real/académica: cualquier mezcla cierra el entorno clínico completo.
reset role;
savepoint mezcla;
alter table public.appointment_requests disable trigger appointment_academic_guard;
insert into public.appointment_requests (user_id, dentist_id, contact_name, contact_email, preferred_date, status, is_demo)
  values (public.qa_ac_id(4), public.qa_ac_id(11), 'Real', 'r@qa.test', current_date, 'requested', true);
select public.qa_ac_actor(2);
do $$ begin if clinical_service.configuration()->>'enabled' is distinct from 'false' then raise exception 'QA_AC: mezcla no detectada'; end if; end $$;
rollback to savepoint mezcla;

-- Revocación: desactivar retira permisos y acceso a las citas.
set local role authenticated;
select public.qa_ac_actor(1);
do $$ declare r jsonb := public.qa_ac_call('desactivar', jsonb_build_object('professionalId', public.qa_ac_id(21)), 6);
begin
  if r->>'codigo' is distinct from 'PERFIL_DEMO_DESACTIVADO' or (r->>'permisosRevocados')::integer < 1 then raise exception 'QA_AC: desactivar %', r; end if;
end $$;
select public.qa_ac_actor(2);
do $$ begin if exists (select 1 from public.appointment_requests where dentist_id = public.qa_ac_id(11)) then raise exception 'QA_AC: acceso tras desactivar'; end if; end $$;
select public.qa_ac_falla(format('select public.appointment_evaluations_for_professional(%L)', public.qa_ac_id(50)), '42501');
reset role;
do $$ begin
  if exists (select 1 from clinical.clinical_access_grants where membership_id = public.qa_ac_id(24) and revoked_at is null)
    or exists (select 1 from public.smile_analysis_access_grants where professional_id = public.qa_ac_id(21) and revoked_at is null)
    or not exists (select 1 from public.dentists where id = public.qa_ac_id(11) and is_demo and not is_active) then
    raise exception 'QA_AC: revocación incompleta';
  end if;
end $$;

-- Nunca se convierte un perfil ficticio en real: manage_professionals_v1 sigue rechazándolo.
set local role authenticated;
select public.qa_ac_actor(1);
do $$ begin
  if public.dentaia_manage_professionals_v1(public.qa_ac_id(7), 'habilitar', jsonb_build_object('professionalId', public.qa_ac_id(21)))->>'codigo'
    is distinct from 'PERFIL_DEMO_NO_MODIFICABLE' then raise exception 'QA_AC: perfil demo convertible'; end if;
end $$;

reset role;
select 'QA_MODO_ACADEMICO: correcto' as resultado;
rollback;

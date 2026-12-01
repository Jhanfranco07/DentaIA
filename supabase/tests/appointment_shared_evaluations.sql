-- Compartir evaluaciones ligado a la cita (20261202100000). Lo ejecuta scripts/qa-citas-postgres.mjs
-- sobre PostgreSQL vacío (PGlite en local, psql en CI). Todo termina en ROLLBACK: no deja datos.
begin;

create or replace function clinical_service.configuration() returns jsonb language sql stable set search_path = '' as $$
  select '{"enabled":true,"purpose":"qa-cita","policyVersion":"qa-cita.v1","maxGrantSeconds":604800,"maxResources":100,"maxPage":50,"maxNested":100}'::jsonb
$$;
create function public.qa_cita_id(n integer) returns uuid language sql immutable as $$ select ('7c000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function public.qa_cita_actor(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', public.qa_cita_id(n), 'session_id', public.qa_cita_id(n + 100),
    'role', 'authenticated', 'exp', extract(epoch from clock_timestamp()) + 3600)::text, true)
$$;
create function public.qa_cita_denied(statement text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'QA_CITA: se esperaba denegación: %', statement;
exception when insufficient_privilege then null;
end $$;
grant execute on function public.qa_cita_id(integer), public.qa_cita_actor(integer), public.qa_cita_denied(text) to authenticated;

insert into auth.users (id, aud, is_anonymous, confirmed_at, raw_app_meta_data)
select pg_temp_id, 'authenticated', false, now(),
  jsonb_build_object('dentaia', jsonb_build_object('version', 1, 'estado', 'activo', 'roles', jsonb_build_array(rol)))
from (select public.qa_cita_id(n) as pg_temp_id, rol from (values (1, 'paciente'), (2, 'paciente'), (3, 'odontologo'), (4, 'odontologo'), (5, 'superusuario')) f(n, rol)) u;
insert into auth.sessions (id, user_id) select public.qa_cita_id(n + 100), public.qa_cita_id(n) from generate_series(1, 5) n;

insert into public.dentists (id, name, is_demo, is_active)
values (public.qa_cita_id(11), 'Odontóloga QA', false, true), (public.qa_cita_id(12), 'Odontólogo ajeno QA', false, true);
insert into clinical.clinics (id, name) values (public.qa_cita_id(20), 'Clínica QA cita');
insert into clinical.professional_accounts (id, user_id, dentist_id) values (public.qa_cita_id(21), public.qa_cita_id(3), public.qa_cita_id(11)), (public.qa_cita_id(22), public.qa_cita_id(4), public.qa_cita_id(12));
insert into clinical.professional_verifications (professional_id, reviewed_by, decision, reference, reason)
select id, public.qa_cita_id(5), 'approved', 'QA-CITA', 'Sintético' from clinical.professional_accounts where id in (public.qa_cita_id(21), public.qa_cita_id(22));
update clinical.professional_accounts set status = 'verified' where id in (public.qa_cita_id(21), public.qa_cita_id(22));
insert into clinical.clinic_memberships (id, clinic_id, professional_id, valid_from)
values (public.qa_cita_id(23), public.qa_cita_id(20), public.qa_cita_id(21), now() - interval '10 days'), (public.qa_cita_id(24), public.qa_cita_id(20), public.qa_cita_id(22), now() - interval '10 days');

insert into public.smile_analysis_consents (id, patient_id, consent_version) values (public.qa_cita_id(30), public.qa_cita_id(1), 'smile-storage.v1');
insert into public.smile_analyses (id, patient_id, consent_id, engine_version, status, technical_result, original_object_path, overlay_object_path)
values (public.qa_cita_id(31), public.qa_cita_id(1), public.qa_cita_id(30), 'Smile V17 · teeth-4coz7/1', 'completed',
  '{"result":{"status":"evaluable","regions":[{"region_id":3,"level":"Leve","evaluable":true}],"limitations":["Orientativo"]}}',
  public.qa_cita_id(1)::text || '/' || public.qa_cita_id(31)::text || '/original.jpg', public.qa_cita_id(1)::text || '/' || public.qa_cita_id(31)::text || '/overlay.png'),
  (public.qa_cita_id(32), public.qa_cita_id(1), public.qa_cita_id(30), 'Smile V17', 'not_evaluable', '{"result":{"status":"not_evaluable","regions":[]}}', null, null);
insert into storage.objects (bucket_id, name) values ('smile-analysis-private', public.qa_cita_id(1)::text || '/' || public.qa_cita_id(31)::text || '/original.jpg');
insert into clinical.premium_history_consents (id, user_id, purpose, version) values (public.qa_cita_id(40), public.qa_cita_id(1), 'premium_history_results', 'di214.v1');
insert into clinical.premium_evaluations (user_id, id, evaluated_at, result_consent_id, result)
values (public.qa_cita_id(1), public.qa_cita_id(41), now(), public.qa_cita_id(40), '{"schema_version":"dentaia.premium-vision-result.v1","provider":{"id":"rf-detr-premium","availability":"available"},"model":{"identifier":"dentaia-kids-ml/dentadetect","version":"qa"},"evaluation":{"status":"evaluated_no_detections","detections":[],"limitations":[]}}'),
       (public.qa_cita_id(1), public.qa_cita_id(42), now() - interval '1 day', public.qa_cita_id(40), '{"schema_version":"dentaia.premium-vision-result.v1","provider":{"id":"rf-detr-premium","availability":"available"},"model":{"identifier":"dentaia-kids-ml/dentadetect","version":"qa"},"evaluation":{"status":"evaluated_no_detections","detections":[],"limitations":[]}}');

insert into public.appointment_requests (id, user_id, dentist_id, contact_name, contact_email, preferred_date, status, is_demo)
values (public.qa_cita_id(50), public.qa_cita_id(1), public.qa_cita_id(11), 'Paciente QA', 'cita1@qa.test', (now() at time zone 'America/Lima')::date, 'requested', false),
       (public.qa_cita_id(51), public.qa_cita_id(2), public.qa_cita_id(11), 'Otro paciente', 'cita2@qa.test', (now() at time zone 'America/Lima')::date, 'requested', false),
       (public.qa_cita_id(52), public.qa_cita_id(1), public.qa_cita_id(11), 'Paciente QA', 'cita1@qa.test', (now() at time zone 'America/Lima')::date + 3, 'requested', false);

do $$ begin
  if has_function_privilege('anon', 'public.share_evaluations_with_appointment(uuid,jsonb,boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'public.appointment_evaluations_for_professional(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'clinical_service.appointment_clinical_link(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.appointment_professional_owner(uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.appointment_shared_evaluations', 'INSERT') then
    raise exception 'QA_CITA: privilegios inesperados';
  end if;
end $$;

set local role authenticated;
-- Paciente: solo evaluaciones propias, compartibles y en citas propias activas.
select public.qa_cita_actor(1);
do $$ begin
  if public.share_evaluations_with_appointment(public.qa_cita_id(50), jsonb_build_array(jsonb_build_object('kind','smile','id',public.qa_cita_id(31)),
      jsonb_build_object('kind','premium','id',public.qa_cita_id(41)), jsonb_build_object('kind','premium','id',public.qa_cita_id(42))), true) is distinct from 3 then
    raise exception 'QA_CITA: adjuntar falló';
  end if;
end $$;
select public.qa_cita_denied(format($q$select public.share_evaluations_with_appointment(%L, '[{"kind":"smile","id":"%s"}]', true)$q$, public.qa_cita_id(50), public.qa_cita_id(32)));
select public.qa_cita_denied(format($q$select public.share_evaluations_with_appointment(%L, '[{"kind":"smile","id":"%s"}]', true)$q$, public.qa_cita_id(51), public.qa_cita_id(31)));
select public.qa_cita_actor(2);
select public.qa_cita_denied(format($q$select public.share_evaluations_with_appointment(%L, '[{"kind":"smile","id":"%s"}]', true)$q$, public.qa_cita_id(51), public.qa_cita_id(31)));

-- Odontólogo: con la cita pendiente solo ve el recuento; el odontólogo ajeno no ve nada.
select public.qa_cita_actor(3);
do $$ declare r jsonb := public.appointment_evaluations_for_professional(public.qa_cita_id(50));
begin
  if (r->>'visible') is distinct from 'false' or (r->>'count')::integer is distinct from 3 or coalesce(jsonb_array_length(r->'items'), -1) is distinct from 0 then raise exception 'QA_CITA: pendiente expone datos %', r; end if;
  if (public.appointment_share_counts_for_professional(public.qa_cita_id(11))->>public.qa_cita_id(50)::text)::integer is distinct from 3 then raise exception 'QA_CITA: recuento incorrecto'; end if;
end $$;
select set_config('storage.operation', 'object.get_authenticated', true);
do $$ begin if exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_CITA: foto visible antes de confirmar'; end if; end $$;
select public.qa_cita_actor(4);
select public.qa_cita_denied(format('select public.appointment_evaluations_for_professional(%L)', public.qa_cita_id(50)));
select public.qa_cita_denied(format('select public.appointment_share_counts_for_professional(%L)', public.qa_cita_id(11)));

-- Al confirmar ve el contenido y la foto (solo descarga autenticada, nunca firma).
select public.qa_cita_actor(3);
select public.gestionar_cita_profesional(public.qa_cita_id(50), 'confirmar');
do $$ declare r jsonb := public.appointment_evaluations_for_professional(public.qa_cita_id(50));
begin
  if (r->>'visible') is distinct from 'true' or coalesce(jsonb_array_length(r->'items'), -1) is distinct from 3 then raise exception 'QA_CITA: confirmada sin datos %', r; end if;
end $$;
do $$ begin if not exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_CITA: foto no disponible tras confirmar'; end if; end $$;
select set_config('storage.operation', 'object.sign', true);
do $$ begin if exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_CITA: firma de URL permitida'; end if; end $$;
select public.qa_cita_actor(4);
select set_config('storage.operation', 'object.get_authenticated', true);
do $$ begin if exists (select 1 from storage.objects where bucket_id = 'smile-analysis-private') then raise exception 'QA_CITA: foto visible para ajeno'; end if; end $$;

-- El paciente retira una de las evaluaciones Premium.
select public.qa_cita_actor(1);
select public.unshare_appointment_evaluation((select id from public.appointment_shared_evaluations where appointment_id = public.qa_cita_id(50) and evaluation_id = public.qa_cita_id(42)));
select public.qa_cita_actor(3);
do $$ begin
  if coalesce(jsonb_array_length(public.appointment_evaluations_for_professional(public.qa_cita_id(50))->'items'), -1) is distinct from 2 then raise exception 'QA_CITA: retirada no aplicada'; end if;
end $$;

-- Atendida: atención DI-36, permiso ligado y observación en el odontograma.
do $$ declare r jsonb := public.gestionar_cita_profesional(public.qa_cita_id(50), 'completar');
begin
  if r->'expediente'->>'linked' is distinct from 'true' then raise exception 'QA_CITA: no se vinculó el expediente %', r; end if;
end $$;
-- Equivale al COMMIT de PostgREST: los triggers diferidos se ejecutan con el rol del cliente.
set constraints all immediate;
reset role;
do $$ declare record_id uuid;
begin
  select id into record_id from clinical.patient_records where user_id = public.qa_cita_id(1);
  if record_id is null or not exists (select 1 from clinical.clinical_encounters where patient_id = record_id and membership_id = public.qa_cita_id(23))
    or not exists (select 1 from clinical.clinical_access_grants where patient_id = record_id and membership_id = public.qa_cita_id(23) and revoked_at is null)
    or not exists (select 1 from public.smile_analysis_access_grants where analysis_id = public.qa_cita_id(31) and professional_id = public.qa_cita_id(21) and revoked_at is null)
    or not exists (select 1 from clinical.premium_grant_evaluations where evaluation_id = public.qa_cita_id(41))
    or exists (select 1 from clinical.premium_grant_evaluations where evaluation_id = public.qa_cita_id(42)) then
    raise exception 'QA_CITA: vínculo clínico incompleto o incluye una evaluación retirada';
  end if;
end $$;
select set_config('qa.record', (select id::text from clinical.patient_records where user_id = public.qa_cita_id(1)), true);
set local role authenticated;
select public.qa_cita_actor(3);
do $$ declare chart jsonb := public.access_clinical_odontogram(current_setting('qa.record')::uuid, public.qa_cita_id(23));
begin
  if (chart->>'status')::integer is distinct from 200 or coalesce(jsonb_array_length(chart->'data'->'analyses'), 0) < 1
    or not exists (select 1 from jsonb_array_elements(chart->'data'->'analyses') a where a->>'id' = public.qa_cita_id(31)::text) then
    raise exception 'QA_CITA: odontograma sin observaciones %', chart;
  end if;
  -- Con PR #129 el odontograma incluye además la evaluación Premium vinculada a la atención.
  if to_regprocedure('clinical_service.odontogram_premium(uuid,uuid,uuid[],uuid)') is not null and (
    not exists (select 1 from jsonb_array_elements(chart->'data'->'analyses') a where a->>'id' = public.qa_cita_id(41)::text and a->>'source' = 'premium-vision')
    or exists (select 1 from jsonb_array_elements(chart->'data'->'analyses') a where a->>'id' = public.qa_cita_id(42)::text)) then
    raise exception 'QA_CITA: odontograma Premium incorrecto %', chart;
  end if;
end $$;

-- Rechazada: deja de exponer evaluaciones.
select public.qa_cita_actor(1);
select public.share_evaluations_with_appointment(public.qa_cita_id(52), jsonb_build_array(jsonb_build_object('kind','smile','id',public.qa_cita_id(31))), true);
select public.qa_cita_actor(3);
select public.gestionar_cita_profesional(public.qa_cita_id(52), 'rechazar');
do $$ declare r jsonb := public.appointment_evaluations_for_professional(public.qa_cita_id(52));
begin
  if (r->>'visible') is distinct from 'false' or (r->>'count')::integer is distinct from 0 then raise exception 'QA_CITA: rechazada expone datos %', r; end if;
end $$;
reset role;

select 'QA_CITA: correcto' as resultado;
rollback;

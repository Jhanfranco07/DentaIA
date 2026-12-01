-- Perfiles reales (20261202120000). Lo ejecuta scripts/qa-perfiles-reales-postgres.mjs; termina en ROLLBACK.
begin;
create function public.qa_pr_id(n integer) returns uuid language sql immutable as $$ select ('7d000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
grant execute on function public.qa_pr_id(integer) to authenticated;
insert into auth.users (id, aud, is_anonymous, confirmed_at, raw_app_meta_data)
select public.qa_pr_id(n), 'authenticated', false, now(), jsonb_build_object('dentaia', jsonb_build_object('version', 1, 'estado', 'activo', 'roles', jsonb_build_array(rol)))
from (values (1, 'superusuario'), (2, 'odontologo'), (3, 'odontologo'), (4, 'superusuario')) f(n, rol);
insert into public.dentists (id, name, is_demo, is_active) values (public.qa_pr_id(11), 'Verificada', true, true), (public.qa_pr_id(12), 'Sin membresía', true, true);
insert into clinical.clinics (id, name) values (public.qa_pr_id(20), 'Clínica QA');
insert into clinical.professional_accounts (id, user_id, dentist_id) values (public.qa_pr_id(21), public.qa_pr_id(2), public.qa_pr_id(11)), (public.qa_pr_id(22), public.qa_pr_id(3), public.qa_pr_id(12));
insert into clinical.professional_verifications (professional_id, reviewed_by, decision, reference, reason)
select id, public.qa_pr_id(4), 'approved', 'QA', 'Sintético' from clinical.professional_accounts where id in (public.qa_pr_id(21), public.qa_pr_id(22));
update clinical.professional_accounts set status = 'verified' where id in (public.qa_pr_id(21), public.qa_pr_id(22));
insert into clinical.clinic_memberships (id, clinic_id, professional_id, valid_from) values (public.qa_pr_id(23), public.qa_pr_id(20), public.qa_pr_id(21), now() - interval '1 day');

-- Sin profesional verificado con membresía vigente, un perfil real activo se rechaza.
do $$ begin
  update public.dentists set is_demo = false where id = public.qa_pr_id(12);
  raise exception 'QA_PR: perfil real activo sin membresía aceptado';
exception when check_violation then null; end $$;
do $$ begin
  insert into public.dentists (id, name, is_demo, is_active) values (public.qa_pr_id(13), 'Nuevo real activo', false, true);
  raise exception 'QA_PR: alta real activa sin profesional aceptada';
exception when check_violation then null; end $$;
-- Un perfil real inactivo sí puede existir: es el paso previo a vincular el profesional.
insert into public.dentists (id, name, is_demo, is_active) values (public.qa_pr_id(14), 'Nuevo real inactivo', false, false);

do $$ begin
  if has_function_privilege('anon', 'public.dentaia_set_dentist_real_profile_v1(uuid,uuid,boolean)', 'EXECUTE')
    or has_function_privilege('service_role', 'public.dentaia_set_dentist_real_profile_v1(uuid,uuid,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.dentist_real_profile_guard()', 'EXECUTE') then
    raise exception 'QA_PR: privilegios inesperados';
  end if;
end $$;

set local role authenticated;
-- Sin sesión de administrador válida: 403.
select set_config('request.jwt.claims', jsonb_build_object('sub', public.qa_pr_id(2), 'role', 'authenticated')::text, true);
do $$ begin
  if public.dentaia_set_dentist_real_profile_v1(public.qa_pr_id(30), public.qa_pr_id(11), true)->>'status' is distinct from '403' then
    raise exception 'QA_PR: no administrador aceptado';
  end if;
end $$;
-- Administrador: activa al verificado, rechaza al que no tiene membresía, es idempotente y no reutiliza solicitudes.
select set_config('request.jwt.claims', jsonb_build_object('sub', public.qa_pr_id(1), 'role', 'authenticated')::text, true);
select set_config('qa.admin', 'si', true);
do $$ declare r jsonb;
begin
  r := public.dentaia_set_dentist_real_profile_v1(public.qa_pr_id(31), public.qa_pr_id(11), true);
  if r->>'codigo' is distinct from 'PERFIL_REAL_ACTIVO' then raise exception 'QA_PR: activación fallida %', r; end if;
  if public.dentaia_set_dentist_real_profile_v1(public.qa_pr_id(31), public.qa_pr_id(11), true) is distinct from r then raise exception 'QA_PR: no idempotente'; end if;
  if public.dentaia_set_dentist_real_profile_v1(public.qa_pr_id(31), public.qa_pr_id(12), true)->>'status' is distinct from '409' then raise exception 'QA_PR: solicitud reutilizada aceptada'; end if;
  r := public.dentaia_set_dentist_real_profile_v1(public.qa_pr_id(32), public.qa_pr_id(12), true);
  if r->>'codigo' is distinct from 'PERFIL_REAL_REQUIERE_PROFESIONAL_VERIFICADO' then raise exception 'QA_PR: sin membresía aceptado %', r; end if;
end $$;
reset role;
do $$ begin
  if (select is_demo from public.dentists where id = public.qa_pr_id(11)) is distinct from false
    or (select is_demo from public.dentists where id = public.qa_pr_id(12)) is distinct from true
    or (select count(*) from dentaia_admin_workflows.audit_events where operation = 'dentist_real_profile') is distinct from 1::bigint then
    raise exception 'QA_PR: estado o auditoría incorrectos';
  end if;
end $$;
select 'QA_PERFILES_REALES: correcto';
rollback;

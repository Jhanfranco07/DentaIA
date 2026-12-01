-- Gestión de profesionales y perfiles reales (20261202120000). Lo ejecuta scripts/qa-perfiles-reales-postgres.mjs.
-- Termina en ROLLBACK. Las comparaciones usan IS DISTINCT FROM para que un valor ausente falle.
begin;
create function public.qa_pr_id(n integer) returns uuid language sql immutable as $$ select ('7d000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function public.qa_pr_call(op text, args jsonb, req integer) returns jsonb language sql as $$
  select public.dentaia_manage_professionals_v1(public.qa_pr_id(req), op, args)
$$;
grant execute on function public.qa_pr_id(integer), public.qa_pr_call(text, jsonb, integer) to authenticated;

insert into auth.users (id, aud, is_anonymous, confirmed_at, raw_app_meta_data)
select public.qa_pr_id(n), 'authenticated', false, now(), jsonb_build_object('dentaia', jsonb_build_object('version', 1, 'estado', 'activo', 'roles', jsonb_build_array(rol)))
from (values (1, 'superusuario'), (2, 'odontologo'), (3, 'paciente')) f(n, rol);
update auth.users set email = 'qa' || right(id::text, 2) || '@example.test' where id in (public.qa_pr_id(1), public.qa_pr_id(2), public.qa_pr_id(3));
insert into clinical.clinics (id, name) values (public.qa_pr_id(20), 'Clínica QA');
-- En el arnés real se usa admin_session_valid ORIGINAL con sesión/factor/AMR.
do $$ begin
  if to_regclass('auth.mfa_factors') is not null then
    insert into auth.mfa_factors (id, user_id, status, factor_type)
      select public.qa_pr_id(100+n), public.qa_pr_id(n), 'verified', 'totp' from generate_series(1,2) n;
    insert into auth.sessions (id, user_id, not_after, aal, factor_id)
      select public.qa_pr_id(110+n), public.qa_pr_id(n), now()+interval '1 hour', 'aal2', public.qa_pr_id(100+n) from generate_series(1,2) n;
    insert into auth.mfa_amr_claims (session_id, authentication_method, updated_at)
      select public.qa_pr_id(110+n), 'totp', clock_timestamp() from generate_series(1,2) n;
  end if;
end $$;

do $$ begin
  if has_function_privilege('anon', 'public.dentaia_manage_professionals_v1(uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('service_role', 'public.dentaia_manage_professionals_v1(uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.dentist_real_profile_guard()', 'EXECUTE') then
    raise exception 'QA_PR: privilegios inesperados';
  end if;
  if has_table_privilege('service_role', 'public.dentists', 'INSERT')
    or has_table_privilege('service_role', 'public.dentists', 'UPDATE')
    or has_table_privilege('authenticated', 'public.dentists', 'UPDATE') then
    raise exception 'QA_PR: publicación directa sin MFA';
  end if;
end $$;

-- Guardián: un perfil real activo sin profesional verificado y membresía no puede confirmarse.
do $$ begin
  insert into public.dentists (id, slug, name, specialty, district, consultation_price, initials, avatar_color, description, is_demo, is_active)
    values (public.qa_pr_id(13), 'qa-13', 'Real sin membresía', 'General', 'Lima', 0, 'RS', '#000', 'QA', false, true);
  set constraints public.dentist_real_profile_guard immediate;
  raise exception 'QA_PR: perfil real activo sin membresía aceptado';
exception when check_violation then null; end $$;
set constraints all deferred;

set local role authenticated;
-- Sin sesión de administrador: 403 en listar y en escrituras.
select set_config('request.jwt.claims', jsonb_build_object('sub', public.qa_pr_id(2), 'role', 'authenticated')::text, true);
do $$ begin
  if public.qa_pr_call('listar', null, 90)->>'status' is distinct from '403'
    or public.qa_pr_call('registrar', jsonb_build_object('userId', public.qa_pr_id(2), 'nombre', 'Dra. QA', 'especialidad', 'General', 'distrito', 'Lima'), 91)->>'status' is distinct from '403' then
    raise exception 'QA_PR: no administrador aceptado';
  end if;
end $$;

select set_config('request.jwt.claims', jsonb_build_object('sub', public.qa_pr_id(1), 'role', 'authenticated',
  'aal', 'aal2', 'session_id', public.qa_pr_id(111), 'exp', extract(epoch from now()+interval '1 hour')::bigint)::text, true);
select set_config('qa.admin', 'si', true);
do $$ declare r jsonb; prof uuid; dent uuid;
begin
  if public.qa_pr_call('registrar', jsonb_build_object('userId', repeat('-',36), 'nombre', 'Dra. QA', 'especialidad', 'General', 'distrito', 'Lima'), 501)->>'status' is distinct from '400'
    or public.qa_pr_call('registrar', jsonb_build_object('userId', public.qa_pr_id(2), 'nombre', 'Dra. QA', 'especialidad', 'General', 'distrito', 'Lima', 'admin', true), 502)->>'status' is distinct from '400'
    or public.qa_pr_call('verificar', jsonb_build_object('professionalId', public.qa_pr_id(2), 'decision', null), 503)->>'status' is distinct from '400' then
    raise exception 'QA_PR: entrada malformada aceptada';
  end if;
  -- Registrar: solo cuentas con rol odontólogo activo, una vez.
  if public.qa_pr_call('registrar', jsonb_build_object('userId', public.qa_pr_id(3), 'nombre', 'Paciente', 'especialidad', 'General', 'distrito', 'Lima'), 30)->>'codigo' is distinct from 'CUENTA_NO_ELEGIBLE' then
    raise exception 'QA_PR: paciente registrado como profesional';
  end if;
  r := public.qa_pr_call('registrar', jsonb_build_object('userId', public.qa_pr_id(2), 'nombre', 'Dra. Ana QA', 'especialidad', 'Odontología general', 'distrito', 'Miraflores'), 31);
  if r->>'codigo' is distinct from 'PROFESIONAL_REGISTRADO' then raise exception 'QA_PR: registro fallido %', r; end if;
  prof := (r->>'professionalId')::uuid; dent := (r->>'dentistId')::uuid;
  if public.qa_pr_call('registrar', jsonb_build_object('userId', public.qa_pr_id(2), 'nombre', 'Dra. Ana QA', 'especialidad', 'Odontología general', 'distrito', 'Miraflores'), 31) is distinct from r then
    raise exception 'QA_PR: registro no idempotente';
  end if;
  if public.qa_pr_call('registrar', jsonb_build_object('userId', public.qa_pr_id(2), 'nombre', 'Dra. Ana QA', 'especialidad', 'Odontología general', 'distrito', 'Miraflores'), 32)->>'codigo' is distinct from 'PROFESIONAL_YA_REGISTRADO' then
    raise exception 'QA_PR: registro duplicado aceptado';
  end if;
  -- Habilitar antes de verificar: rechazado.
  if public.qa_pr_call('habilitar', jsonb_build_object('professionalId', prof, 'clinicId', public.qa_pr_id(20)), 33)->>'codigo' is distinct from 'PROFESIONAL_NO_VERIFICADO' then
    raise exception 'QA_PR: habilitado sin verificar';
  end if;
  -- Verificar con credencial; luego habilitar sin clínica (409) y con clínica (membresía + perfil activo).
  r := public.qa_pr_call('verificar', jsonb_build_object('professionalId', prof, 'decision', 'approved', 'referencia', 'COP 00000 (demo)', 'motivo', 'Credencial sintética revisada'), 34);
  if r->>'codigo' is distinct from 'PROFESIONAL_VERIFICADO' then raise exception 'QA_PR: verificación fallida %', r; end if;
  if public.qa_pr_call('habilitar', jsonb_build_object('professionalId', prof), 35)->>'codigo' is distinct from 'MEMBRESIA_REQUERIDA' then
    raise exception 'QA_PR: habilitado sin membresía';
  end if;
  r := public.qa_pr_call('habilitar', jsonb_build_object('professionalId', prof, 'clinicId', public.qa_pr_id(20)), 36);
  if r->>'codigo' is distinct from 'PERFIL_HABILITADO' then raise exception 'QA_PR: habilitación fallida %', r; end if;
  -- Listado: datos, credenciales, membresía vigente, real/demo y trazabilidad.
  r := public.qa_pr_call('listar', null, 99);
  if not exists (select 1 from jsonb_array_elements(r->'profesionales') p
      where p->>'professionalId' = prof::text and p->>'estadoProfesional' = 'verified'
        and p->'perfil'->>'esDemo' = 'false' and p->'perfil'->>'activo' = 'true'
        and p->'credenciales'->0->>'referencia' = 'COP 00000 (demo)'
        and exists (select 1 from jsonb_array_elements(p->'membresias') m where m->>'vigente' = 'true')) then
    raise exception 'QA_PR: listado incompleto %', r->'profesionales';
  end if;
  if (select count(*) from jsonb_array_elements(r->'auditoria') e where e->>'operacion' in ('professional_register','professional_verify','dentist_profile_enable','membership_link')) is distinct from 4::bigint then
    raise exception 'QA_PR: trazabilidad incompleta %', r->'auditoria';
  end if;
  -- Desactivar oculta el perfil sin borrar la membresía.
  if public.qa_pr_call('desactivar', jsonb_build_object('professionalId', prof), 37)->>'codigo' is distinct from 'PERFIL_DESACTIVADO' then
    raise exception 'QA_PR: desactivación fallida';
  end if;
  -- Una solicitud no se reutiliza para otra operación.
  if public.qa_pr_call('desactivar', jsonb_build_object('professionalId', prof), 34)->>'status' is distinct from '409' then
    raise exception 'QA_PR: solicitud reutilizada aceptada';
  end if;
end $$;
-- Autoverificación prohibida aunque la sesión sea de administrador.
reset role;
update auth.users set raw_app_meta_data = jsonb_set(raw_app_meta_data, '{dentaia,roles}', '["odontologo","superusuario"]') where id = public.qa_pr_id(2);
select set_config('qa.prof', (select id::text from clinical.professional_accounts where user_id = public.qa_pr_id(2)), true);
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', public.qa_pr_id(2), 'role', 'authenticated',
  'aal', 'aal2', 'session_id', public.qa_pr_id(112), 'exp', extract(epoch from now()+interval '1 hour')::bigint)::text, true);
do $$ begin
  if public.qa_pr_call('verificar', jsonb_build_object('professionalId', current_setting('qa.prof'),
      'decision', 'approved', 'referencia', 'COP 1', 'motivo', 'Autoverificación'), 40)->>'codigo' is distinct from 'AUTOVERIFICACION_PROHIBIDA' then
    raise exception 'QA_PR: autoverificación aceptada';
  end if;
end $$;
reset role;
-- El estado final cumple el guardián al cerrar la transacción.
set constraints all immediate;
do $$ begin
  if (select is_active from public.dentists d join clinical.professional_accounts p on p.dentist_id = d.id where p.user_id = public.qa_pr_id(2)) is distinct from false then
    raise exception 'QA_PR: estado final incorrecto';
  end if;
end $$;
set constraints all deferred;
-- Pérdida de elegibilidad sin depender de una nueva escritura en dentists.
do $$ declare prof uuid; dent uuid; original jsonb; begin
  select id, dentist_id into prof, dent from clinical.professional_accounts where user_id = public.qa_pr_id(2);
  select raw_app_meta_data into original from auth.users where id = public.qa_pr_id(2);
  update public.dentists set is_active = true where id = dent;
  if public.dentist_real_profile_eligible(dent) is not true then raise exception 'QA_PR: elegibilidad inicial'; end if;
  if to_regclass('public.dentist_public_locations') is not null then
    insert into public.dentist_public_locations (dentist_id,clinic_id,practice_name,practice_address,latitude,longitude,publication_status,verified_at,verified_by,verification_reference)
      values (dent,public.qa_pr_id(20),'Consultorio QA','Dirección sintética QA',-12,-77,'published',clock_timestamp(),public.qa_pr_id(1),'Documento QA aislado');
  end if;
  begin
    insert into clinical.professional_verifications (professional_id,reviewed_by,decision,reference,reason,reviewed_at)
      values (prof,public.qa_pr_id(1),'rejected','Revisión QA','Revocación QA',clock_timestamp()+interval '1 second');
    if public.dentist_real_profile_eligible(dent) is not false then raise exception 'QA_PR: pérdida de verificación aceptada'; end if;
    raise sqlstate 'ZQ001';
  exception when sqlstate 'ZQ001' then null; end;
  begin
  update clinical.clinic_memberships set valid_until = clock_timestamp() - interval '1 microsecond' where professional_id = prof;
  if public.contacto_odontologo_autorizado(dent,false) is not false then raise exception 'QA_PR: membresía expirada aceptada'; end if;
  begin
    insert into public.appointment_requests (user_id,dentist_id,contact_name,contact_email,preferred_date,is_demo)
      values (public.qa_pr_id(3),dent,'Paciente QA','qa@example.test',current_date+1,false);
    raise exception 'QA_PR: cita con membresía expirada aceptada';
  exception when check_violation then
    if sqlerrm <> 'PROFESIONAL_NO_ELEGIBLE' then raise; end if;
  end;
  raise sqlstate 'ZQ001';
  exception when sqlstate 'ZQ001' then null; end;
  update clinical.clinic_memberships set status = 'inactive' where professional_id = prof;
  if public.dentist_real_profile_eligible(dent) is not false then raise exception 'QA_PR: revocación aceptada'; end if;
  update clinical.clinic_memberships set status = 'active' where professional_id = prof;
  update clinical.professional_accounts set status = 'suspended' where id = prof;
  if public.dentist_real_profile_eligible(dent) is not false then raise exception 'QA_PR: suspensión aceptada'; end if;
  update clinical.professional_accounts set status = 'verified' where id = prof;
  update auth.users set raw_app_meta_data = jsonb_set(original,'{dentaia,roles}','null') where id = public.qa_pr_id(2);
  if public.dentist_real_profile_eligible(dent) is not false then raise exception 'QA_PR: rol nulo aceptado'; end if;
  update auth.users set raw_app_meta_data = jsonb_set(original,'{dentaia,roles}','["paciente"]') where id = public.qa_pr_id(2);
  if public.dentist_real_profile_eligible(dent) is not false then raise exception 'QA_PR: pérdida de rol aceptada'; end if;
  update auth.users set raw_app_meta_data = original, banned_until = now()+interval '1 hour' where id = public.qa_pr_id(2);
  if public.dentist_real_profile_eligible(dent) is not false then raise exception 'QA_PR: cuenta bloqueada aceptada'; end if;
  update auth.users set banned_until = null where id = public.qa_pr_id(2);
  update clinical.clinics set status = 'inactive' where id = public.qa_pr_id(20);
  if public.dentist_real_profile_eligible(dent) is not false then raise exception 'QA_PR: clínica inactiva aceptada'; end if;
  update clinical.clinics set status = 'active' where id = public.qa_pr_id(20);
  perform set_config('qa.dent',dent::text,true);
  -- Estado ineligible para comprobar RLS pública bajo anon (sin acceso clínico).
  update auth.users set raw_app_meta_data = jsonb_set(original,'{dentaia,estado}','"suspendido"') where id = public.qa_pr_id(2);
end $$;
set local role anon;
do $$ begin
  if exists (select 1 from public.dentists where id = current_setting('qa.dent')::uuid) then
    raise exception 'QA_PR: directorio revela profesional inelegible';
  end if;
  if to_regclass('public.dentist_public_locations') is not null then
    if exists (select 1 from public.dentist_public_locations where dentist_id = current_setting('qa.dent')::uuid) then
      raise exception 'QA_PR: sede pública de profesional inelegible';
    end if;
  end if;
end $$;
reset role;
update auth.users set raw_app_meta_data = jsonb_set(raw_app_meta_data,'{dentaia,estado}','"activo"') where id = public.qa_pr_id(2);
update public.dentists set is_active = false where id = current_setting('qa.dent')::uuid;
set constraints all immediate;
-- Una cuenta con sesión MFA válida pero metadatos ausentes debe fallar cerrada
-- también en el flujo administrativo de membresías reutilizado.
update auth.users set raw_app_meta_data = null where id = public.qa_pr_id(2);
set local role authenticated;
do $$ begin
  if public.qa_pr_call('listar', null, 504)->>'status' is distinct from '403'
    or dentaia_admin_workflows.manage_clinic_membership_v1(public.qa_pr_id(505),'listar',null,null,null)->>'status' is distinct from '403' then
    raise exception 'QA_PR: metadatos nulos eluden autorización';
  end if;
end $$;
reset role;
update auth.users set raw_app_meta_data = jsonb_build_object('dentaia',jsonb_build_object('version',1,'estado','activo','roles',jsonb_build_array('odontologo'))) where id = public.qa_pr_id(2);
select 'QA_PERFILES_REALES: correcto';
rollback;

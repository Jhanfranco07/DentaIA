-- Modalidad académica para odontólogos de demostración (decisión del 2026-12-01).
-- Objetivo: que el profesor recorra el flujo completo con las cuentas sintéticas FASE8 sin convertir
-- perfiles ficticios en reales ni conceder credenciales clínicas falsas.
--  * Cuenta académica = app_metadata.dentaia_development.dataset = 'fase8-synthetic-v1' (solo lo
--    escribe el servidor de Auth). Odontólogo académico = perfil is_demo=true, activo, cuya cuenta es
--    académica y cumple la misma elegibilidad vigente que un perfil real (verificación, rol, membresía).
--  * Aislamiento: las citas con odontólogos académicos solo las crean pacientes académicos y las
--    cuentas académicas no pueden solicitar citas reales. Una cita académica sigue siendo is_demo=true.
--  * Las citas académicas recorren confirmar/rechazar/atender/cancelar, adjuntos con consentimiento,
--    atención DI-36, odontograma y revocación con las mismas funciones y controles que las reales.
--  * clinical_service.configuration() deja de exigir un lote congelado de UUID (que se apagaba con
--    cualquier cita nueva) y pasa a exigir aislamiento: ninguna atención, permiso o cita mezcla
--    cuentas académicas con cuentas reales. Sigue habilitado solo para cuentas académicas.
--  * Activación por superusuario con MFA reciente, idempotente y auditada (manage_academic_demo_v1).
-- Aditiva: no borra datos ni modifica migraciones anteriores.
begin;

do $$
begin
  if to_regclass('public.appointment_requests') is null
    or to_regclass('public.appointment_shared_evaluations') is null
    or to_regclass('clinical.professional_accounts') is null
    or to_regclass('clinical.clinical_access_grants') is null
    or to_regclass('dentaia_admin_workflows.audit_events') is null
    or to_regprocedure('public.dentist_real_profile_eligible(uuid)') is null
    or to_regprocedure('public.contacto_odontologo_autorizado(uuid,boolean)') is null
    or to_regprocedure('public.appointment_professional_owner(uuid)') is null
    or to_regprocedure('dentaia_admin_workflows.admin_session_valid()') is null
    or to_regprocedure('clinical_service.configuration()') is null
    or to_regrole('dentaia_clinical_executor') is null then
    raise exception 'ACADEMIC_DEMO_PREREQUISITES_MISSING';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Predicados
-- ---------------------------------------------------------------------------------------------
create function public.dentaia_cuenta_academica(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select u.aud = 'authenticated' and u.is_anonymous is false and u.confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
      and u.raw_app_meta_data #>> '{dentaia,version}' = '1'
      and u.raw_app_meta_data #>> '{dentaia,estado}' = 'activo'
      and u.raw_app_meta_data #>> '{dentaia_development,dataset}' = 'fase8-synthetic-v1'
    from auth.users u where u.id = p_user), false)
$$;

-- Perfil ficticio habilitado para la modalidad académica. Reutiliza la elegibilidad vigente de #131.
create function public.dentist_academic_demo(p_dentist_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.dentists d join clinical.professional_accounts pa on pa.dentist_id = d.id
    where d.id = p_dentist_id and d.is_demo is true and d.is_active is true
      and public.dentaia_cuenta_academica(pa.user_id)
      and public.dentist_real_profile_eligible(d.id))
$$;

-- Par académico: odontólogo académico habilitado y paciente académico; con p_propietario exige
-- además que quien llama sea el titular del perfil.
create function public.cita_academica_autorizada(p_dentist_id uuid, p_patient uuid, p_propietario boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.dentist_academic_demo(p_dentist_id) and public.dentaia_cuenta_academica(p_patient)
    and (p_propietario is not true or exists (
      select 1 from clinical.professional_accounts pa
      where pa.dentist_id = p_dentist_id and pa.user_id = (select auth.uid())))
$$;

-- Titular de un perfil académico con rol odontólogo activo.
create function public.odontologo_academico_propietario(p_dentist_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (u.raw_app_meta_data #> '{dentaia,roles}') ? 'odontologo'
       and coalesce(u.raw_app_meta_data #>> '{dentaia,estado}', '') = 'activo'
    from auth.users u where u.id = (select auth.uid())), false)
    and public.dentist_academic_demo(p_dentist_id)
    and exists (select 1 from clinical.professional_accounts pa
      where pa.dentist_id = p_dentist_id and pa.user_id = (select auth.uid()))
$$;

-- Autorización profesional única para citas reales y académicas.
create function public.cita_profesional_autorizada(p_is_demo boolean, p_dentist_id uuid, p_patient uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_is_demo is false then public.appointment_professional_owner(p_dentist_id)
    when p_is_demo is true then public.odontologo_academico_propietario(p_dentist_id)
      and public.cita_academica_autorizada(p_dentist_id, p_patient, true)
    else false end
$$;

-- Datos públicos para la interfaz: qué perfiles ficticios están habilitados y si la cuenta es académica.
create function public.dentaia_odontologos_academicos()
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(d.id order by d.name), '{}') from public.dentists d
  where d.is_demo and d.is_active and public.dentist_academic_demo(d.id)
$$;
create function public.dentaia_soy_cuenta_academica()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.dentaia_cuenta_academica((select auth.uid()))
$$;

revoke all on function public.dentaia_cuenta_academica(uuid), public.dentist_academic_demo(uuid),
  public.cita_academica_autorizada(uuid,uuid,boolean), public.odontologo_academico_propietario(uuid),
  public.cita_profesional_autorizada(boolean,uuid,uuid), public.dentaia_odontologos_academicos(),
  public.dentaia_soy_cuenta_academica() from public, anon, authenticated, service_role;
-- Las políticas RLS se evalúan con el rol del cliente.
grant execute on function public.cita_profesional_autorizada(boolean,uuid,uuid), public.dentaia_soy_cuenta_academica()
  to authenticated;
grant execute on function public.dentaia_odontologos_academicos() to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Citas: estados, aislamiento y transiciones
-- ---------------------------------------------------------------------------------------------
alter table public.appointment_requests drop constraint appointment_requests_status_check;
alter table public.appointment_requests add constraint appointment_requests_status_check
  check (status in ('requested','confirmed','declined','completed','cancelled'));

create function public.appointment_academic_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  dentist_demo boolean;
begin
  if tg_op = 'INSERT' then
    select d.is_demo into dentist_demo from public.dentists d where d.id = new.dentist_id;
    if dentist_demo is distinct from new.is_demo then
      raise exception 'CITA_DEMO_INCOHERENTE' using errcode = '23514';
    end if;
    if new.is_demo and public.dentist_academic_demo(new.dentist_id) and not public.dentaia_cuenta_academica(new.user_id) then
      raise exception 'CITA_ACADEMICA_SOLO_CUENTAS_DEMO' using errcode = '23514';
    end if;
    if new.is_demo is false and public.dentaia_cuenta_academica(new.user_id) then
      raise exception 'CUENTA_ACADEMICA_SOLO_DEMO' using errcode = '23514';
    end if;
    if new.status is distinct from 'requested' then
      raise exception 'CITA_ESTADO_INICIAL_INVALIDO' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.user_id is distinct from old.user_id or new.dentist_id is distinct from old.dentist_id
    or new.is_demo is distinct from old.is_demo then
    raise exception 'CITA_IDENTIDAD_INMUTABLE' using errcode = '23514';
  end if;
  if new.status is distinct from old.status then
    if not ((old.status = 'requested' and new.status in ('confirmed','declined','cancelled'))
      or (old.status = 'confirmed' and new.status in ('completed','cancelled'))) then
      raise exception 'TRANSICION_INVALIDA' using errcode = '23514';
    end if;
    if new.is_demo and new.status in ('confirmed','declined','completed')
      and not public.cita_academica_autorizada(new.dentist_id, new.user_id, false) then
      raise exception 'CITA_DEMO_SIN_MODALIDAD_ACADEMICA' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.appointment_academic_guard() from public, anon, authenticated, service_role;
create trigger appointment_academic_guard before insert or update on public.appointment_requests
  for each row execute function public.appointment_academic_guard();

-- Corrige la comparación d.is_demo = is_demo, que se resolvía contra la propia fila de dentists.
drop policy requests_create on public.appointment_requests;
create policy requests_create on public.appointment_requests
for insert to authenticated with check (
  user_id = (select auth.uid()) and status = 'requested'
  and preferred_date >= current_date and exists (
    select 1 from public.dentists d
    where d.id = appointment_requests.dentist_id and d.is_active
      and d.is_demo = appointment_requests.is_demo
      and (d.is_demo or public.contacto_odontologo_autorizado(appointment_requests.dentist_id, false))
  )
);
create policy requests_professional_read_academic on public.appointment_requests
for select to authenticated using (
  is_demo = true and public.cita_profesional_autorizada(is_demo, dentist_id, user_id)
);

-- ---------------------------------------------------------------------------------------------
-- Funciones de citas: misma lógica que #130, con la autorización profesional unificada
-- ---------------------------------------------------------------------------------------------
create or replace function public.gestionar_cita_profesional(p_solicitud_id uuid, p_accion text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_cita public.appointment_requests%rowtype;
  v_estado text;
  v_roles jsonb;
  v_activo boolean;
  v_vinculo jsonb := null;
begin
  if v_actor is null or p_solicitud_id is null
    or p_accion not in ('confirmar','rechazar','completar','cancelar') then
    raise exception 'SOLICITUD_INVALIDA' using errcode='22023';
  end if;
  select coalesce(u.raw_app_meta_data #> '{dentaia,roles}','[]'::jsonb),
         coalesce(u.raw_app_meta_data #>> '{dentaia,estado}','')='activo'
    into v_roles,v_activo from auth.users u where u.id=v_actor;
  if not coalesce(v_activo,false) or not (v_roles ? 'odontologo') then
    raise exception 'NO_AUTORIZADO' using errcode='42501';
  end if;
  select * into v_cita from public.appointment_requests
    where id=p_solicitud_id for update;
  if not found or not public.cita_profesional_autorizada(v_cita.is_demo, v_cita.dentist_id, v_cita.user_id) then
    raise exception 'NO_AUTORIZADO' using errcode='42501';
  end if;
  if p_accion='confirmar' and v_cita.status='requested' then
    v_estado:='confirmed';
  elsif p_accion='rechazar' and v_cita.status='requested' then
    v_estado:='declined';
  elsif p_accion='completar' and v_cita.status='confirmed'
    and v_cita.preferred_date <= (now() at time zone 'America/Lima')::date then
    v_estado:='completed';
  elsif p_accion='cancelar' and v_cita.status='confirmed' then
    v_estado:='cancelled';
  else
    raise exception 'TRANSICION_INVALIDA' using errcode='22023';
  end if;
  update public.appointment_requests set status=v_estado where id=v_cita.id;
  if v_estado = 'completed' then
    -- Subtransacción: si el vínculo clínico falla, la cita queda atendida sin registros parciales.
    begin
      v_vinculo := clinical_service.appointment_clinical_link(v_cita.id, v_actor);
    exception when others then
      v_vinculo := jsonb_build_object('linked', false, 'reason', 'link_failed');
    end;
  end if;
  return jsonb_build_object('ok',true,'estado',v_estado,'expediente',v_vinculo);
end;
$$;

create or replace function public.cancelar_cita_paciente(p_solicitud_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  v_cita public.appointment_requests%rowtype;
begin
  if v_actor is null or p_solicitud_id is null then
    raise exception 'NO_AUTORIZADO' using errcode='42501';
  end if;
  select * into v_cita from public.appointment_requests
    where id=p_solicitud_id for update;
  -- Las solicitudes demo se cancelan igual que las reales; el guardián valida la transición.
  if not found or v_cita.user_id<>v_actor
    or v_cita.status not in ('requested','confirmed') then
    raise exception 'NO_AUTORIZADO' using errcode='42501';
  end if;
  update public.appointment_requests set status='cancelled'
    where id=v_cita.id;
  return true;
end;
$$;

create or replace function public.share_evaluations_with_appointment(p_appointment_id uuid, p_items jsonb, p_accepted boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  cita public.appointment_requests%rowtype;
  item jsonb;
  shared integer := 0;
begin
  if actor is null or p_accepted is distinct from true or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items) not between 1 and 10 then
    raise exception 'APPOINTMENT_SHARE_INVALID' using errcode = '22023';
  end if;
  select * into cita from public.appointment_requests where id = p_appointment_id for share;
  if not found or cita.user_id <> actor or cita.status not in ('requested', 'confirmed')
    or (cita.is_demo and not public.cita_academica_autorizada(cita.dentist_id, actor, false)) then
    raise exception 'APPOINTMENT_SHARE_FORBIDDEN' using errcode = '42501';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item) is distinct from 'object' or item->>'kind' not in ('smile', 'premium')
      or (item->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not public.appointment_evaluation_owned(item->>'kind', (item->>'id')::uuid, actor) then
      raise exception 'APPOINTMENT_SHARE_FORBIDDEN' using errcode = '42501';
    end if;
    insert into public.appointment_shared_evaluations (appointment_id, patient_id, kind, evaluation_id, consent_version)
    values (cita.id, actor, item->>'kind', (item->>'id')::uuid, 'cita-evaluaciones.v1')
    on conflict (appointment_id, kind, evaluation_id) do update
      set revoked_at = null, shared_at = now(), consent_version = excluded.consent_version;
    shared := shared + 1;
  end loop;
  return shared;
end;
$$;

create or replace function public.appointment_evaluations_for_professional(p_appointment_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cita public.appointment_requests%rowtype;
  total integer;
begin
  select * into cita from public.appointment_requests where id = p_appointment_id;
  if not found or not public.cita_profesional_autorizada(cita.is_demo, cita.dentist_id, cita.user_id) then
    raise exception 'APPOINTMENT_SHARE_FORBIDDEN' using errcode = '42501';
  end if;
  select count(*) into total from public.appointment_shared_evaluations s
    where s.appointment_id = cita.id and s.revoked_at is null
      and public.appointment_evaluation_owned(s.kind, s.evaluation_id, s.patient_id);
  if not public.appointment_share_visible(cita.status, cita.preferred_date) then
    return jsonb_build_object('visible', false, 'count', case when cita.status = 'requested' then total else 0 end, 'items', '[]'::jsonb);
  end if;
  return jsonb_build_object('visible', true, 'count', total, 'items', coalesce((
    select jsonb_agg(item order by item->>'date' desc) from (
      select jsonb_build_object('kind', 'smile', 'id', a.id, 'date', a.analyzed_at, 'version', a.engine_version,
        'result', a.technical_result->'result', 'originalPath', a.original_object_path, 'overlayPath', a.overlay_object_path) as item
      from public.appointment_shared_evaluations s
      join public.smile_analyses a on a.id = s.evaluation_id and s.kind = 'smile'
      where s.appointment_id = cita.id and s.revoked_at is null
        and public.appointment_evaluation_owned('smile', a.id, s.patient_id)
      union all
      select jsonb_build_object('kind', 'premium', 'id', e.id, 'date', e.evaluated_at, 'result', e.result)
      from public.appointment_shared_evaluations s
      join clinical.premium_evaluations e on e.id = s.evaluation_id and e.user_id = s.patient_id and s.kind = 'premium'
      where s.appointment_id = cita.id and s.revoked_at is null
        and public.appointment_evaluation_owned('premium', e.id, s.patient_id)
    ) shared_items), '[]'::jsonb));
end;
$$;

create or replace function public.appointment_share_counts_for_professional(p_dentist_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.appointment_professional_owner(p_dentist_id) or public.odontologo_academico_propietario(p_dentist_id)) then
    raise exception 'APPOINTMENT_SHARE_FORBIDDEN' using errcode = '42501';
  end if;
  return coalesce((select jsonb_object_agg(appointment_id::text, total) from (
    select s.appointment_id, count(*) as total
    from public.appointment_shared_evaluations s
    join public.appointment_requests r on r.id = s.appointment_id
    where r.dentist_id = p_dentist_id and s.revoked_at is null
      and (not r.is_demo or public.cita_academica_autorizada(r.dentist_id, r.user_id, false))
      and r.status in ('requested', 'confirmed', 'completed')
      and public.appointment_evaluation_owned(s.kind, s.evaluation_id, s.patient_id)
    group by s.appointment_id) counts), '{}'::jsonb);
end;
$$;

create or replace function public.appointment_smile_photo_allowed(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.appointment_shared_evaluations s
    join public.smile_analyses a on a.id = s.evaluation_id and s.kind = 'smile'
    join public.appointment_requests r on r.id = s.appointment_id
    where (a.original_object_path = object_name or a.overlay_object_path = object_name)
      and object_name like a.patient_id::text || '/%'
      and s.revoked_at is null
      and public.appointment_share_visible(r.status, r.preferred_date)
      and public.appointment_evaluation_owned('smile', a.id, s.patient_id)
      and public.cita_profesional_autorizada(r.is_demo, r.dentist_id, r.user_id))
$$;

create or replace function clinical_service.appointment_clinical_link(p_appointment_id uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cita public.appointment_requests%rowtype;
  cfg jsonb := clinical_service.configuration();
  professional uuid;
  membership uuid;
  record_id uuid;
  encounter uuid := gen_random_uuid();
  grant_id uuid := gen_random_uuid();
  attended timestamptz;
  expires timestamptz;
begin
  select * into cita from public.appointment_requests where id = p_appointment_id;
  if not found or cita.status <> 'completed'
    or (cita.is_demo and not public.cita_academica_autorizada(cita.dentist_id, cita.user_id, false)) then return jsonb_build_object('linked', false, 'reason', 'not_completed'); end if;
  if not exists (select 1 from public.appointment_shared_evaluations s where s.appointment_id = cita.id and s.revoked_at is null) then
    return jsonb_build_object('linked', false, 'reason', 'nothing_shared');
  end if;
  if cfg->>'enabled' is distinct from 'true' or cfg->>'purpose' is null or cfg->>'policyVersion' is null then
    return jsonb_build_object('linked', false, 'reason', 'clinical_disabled');
  end if;
  attended := least(((cita.preferred_date + coalesce(cita.preferred_time, time '09:00')) at time zone 'America/Lima'), now());
  select pa.id, m.id into professional, membership
    from clinical.professional_accounts pa
    join clinical.clinic_memberships m on m.professional_id = pa.id
    where pa.dentist_id = cita.dentist_id and pa.user_id = p_actor and pa.status = 'verified'
      and m.status = 'active' and m.valid_from <= attended and (m.valid_until is null or m.valid_until > now())
    order by m.valid_from desc limit 1;
  if membership is null then return jsonb_build_object('linked', false, 'reason', 'no_membership'); end if;
  insert into clinical.patient_records (user_id) values (cita.user_id) on conflict (user_id) do nothing;
  select id into record_id from clinical.patient_records where user_id = cita.user_id and status = 'active';
  if record_id is null then return jsonb_build_object('linked', false, 'reason', 'record_inactive'); end if;
  expires := least(now() + interval '30 days',
    now() + make_interval(secs => coalesce(nullif(cfg->>'maxGrantSeconds', '')::integer, 2592000)));
  -- encounter_no_cycles es DEFERRABLE INITIALLY DEFERRED: al COMMIT correría con el rol del cliente
  -- (sin acceso al esquema clinical). Se evalúa aquí, con los privilegios de esta función.
  set constraints clinical.encounter_no_cycles immediate;
  insert into clinical.clinical_encounters (id, patient_id, membership_id, attended_at) values (encounter, record_id, membership, attended);
  insert into clinical.clinical_access_grants (id, patient_id, membership_id, purpose, policy_version, expires_at)
    values (grant_id, record_id, membership, cfg->>'purpose', cfg->>'policyVersion', expires);
  insert into clinical.clinical_grant_resources (grant_id, encounter_id) values (grant_id, encounter);
  insert into public.smile_analysis_access_grants (analysis_id, patient_id, professional_id, expires_at)
    select s.evaluation_id, cita.user_id, professional, least(expires, now() + interval '90 days')
    from public.appointment_shared_evaluations s
    where s.appointment_id = cita.id and s.kind = 'smile' and s.revoked_at is null
      and public.appointment_evaluation_owned('smile', s.evaluation_id, cita.user_id)
    on conflict (analysis_id, professional_id) do update
      set expires_at = excluded.expires_at, granted_at = now(), revoked_at = null;
  insert into clinical.premium_grant_evaluations (grant_id, user_id, evaluation_id, share_photo)
    select grant_id, cita.user_id, s.evaluation_id, false
    from public.appointment_shared_evaluations s
    where s.appointment_id = cita.id and s.kind = 'premium' and s.revoked_at is null
      and public.appointment_evaluation_owned('premium', s.evaluation_id, cita.user_id)
    on conflict do nothing;
  perform clinical_service.audit_event(gen_random_uuid(), p_actor, record_id, membership, grant_id,
    'grant_access', 'allowed', 'APPOINTMENT_COMPLETED_SHARE');
  return jsonb_build_object('linked', true, 'encounterId', encounter, 'grantId', grant_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Entorno clínico académico: aislamiento en lugar de lote congelado
-- ---------------------------------------------------------------------------------------------
create function clinical_service.academic_environment_ok()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.dentaia_cuenta_academica((select u.id from auth.users u where u.id::text =
      coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')))
    -- Atenciones y permisos: la cuenta del profesional y la del paciente son ambas académicas o ambas reales.
    and not exists (
      select 1 from clinical.clinical_encounters e
      join clinical.clinic_memberships m on m.id = e.membership_id
      join clinical.professional_accounts pa on pa.id = m.professional_id
      join clinical.patient_records pr on pr.id = e.patient_id
      where public.dentaia_cuenta_academica(pa.user_id) is distinct from public.dentaia_cuenta_academica(pr.user_id))
    and not exists (
      select 1 from clinical.clinical_access_grants g
      join clinical.clinic_memberships m on m.id = g.membership_id
      join clinical.professional_accounts pa on pa.id = m.professional_id
      join clinical.patient_records pr on pr.id = g.patient_id
      where public.dentaia_cuenta_academica(pa.user_id) is distinct from public.dentaia_cuenta_academica(pr.user_id))
    -- Un permiso solo referencia atenciones de su propio paciente.
    and not exists (
      select 1 from clinical.clinical_grant_resources x
      join clinical.clinical_access_grants g on g.id = x.grant_id
      join clinical.clinical_encounters e on e.id = x.encounter_id
      where e.patient_id <> g.patient_id)
    -- Sin documentos clínicos reales en atenciones académicas.
    and not exists (
      select 1 from clinical.clinical_documents doc
      join clinical.clinical_encounters e on e.id = doc.encounter_id
      join clinical.patient_records pr on pr.id = e.patient_id
      where public.dentaia_cuenta_academica(pr.user_id) and doc.availability <> 'unavailable')
    -- Citas con perfiles de cuentas académicas: solo de pacientes académicos.
    and not exists (
      select 1 from public.appointment_requests r
      join clinical.professional_accounts pa on pa.dentist_id = r.dentist_id
      where public.dentaia_cuenta_academica(pa.user_id) and not public.dentaia_cuenta_academica(r.user_id))
$$;
revoke all on function clinical_service.academic_environment_ok() from public, anon, authenticated, service_role;
grant execute on function clinical_service.academic_environment_ok() to dentaia_clinical_executor;

create or replace function clinical_service.configuration() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'enabled', coalesce(clinical_service.academic_environment_ok(), false),
    'policyVersion', 'QA-NO-CLINICO-v1', 'purpose', 'academic_shared_history_qa', 'maxGrantSeconds', 86400,
    'maxResources', 100, 'maxPage', 50, 'maxNested', 100,
    'environment', 'academic_remote', 'dataset', 'fase8-synthetic-v1')
$$;
revoke all on function clinical_service.configuration() from public, anon, authenticated, service_role;
grant execute on function clinical_service.configuration() to dentaia_clinical_executor;

-- ---------------------------------------------------------------------------------------------
-- Activación administrativa de perfiles académicos
-- ---------------------------------------------------------------------------------------------
alter table dentaia_admin_workflows.audit_events drop constraint audit_events_operation_check;
alter table dentaia_admin_workflows.audit_events add constraint audit_events_operation_check
  check (operation in ('membership_link','membership_revoke','review_moderate','report_moderate',
    'professional_register','professional_verify','dentist_profile_enable','dentist_profile_disable',
    'academic_demo_enable','academic_demo_disable'));

create function dentaia_admin_workflows.manage_academic_demo_v1(p_request_id uuid, p_operation text, p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
set lock_timeout = '3s' set statement_timeout = '8s' as $$
declare
  actor uuid := auth.uid();
  args jsonb := coalesce(p_args, '{}'::jsonb);
  operation_name text;
  previous dentaia_admin_workflows.audit_events;
  professional clinical.professional_accounts;
  profile public.dentists;
  result_value jsonb;
  revoked integer := 0;
begin
  if dentaia_admin_workflows.admin_session_valid() is not true then
    return jsonb_build_object('ok', false, 'status', 403, 'codigo', 'ROL_O_MFA_INSUFICIENTE');
  end if;
  if jsonb_typeof(args) is distinct from 'object' or octet_length(args::text) > 1024 then
    return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'DATOS_INVALIDOS');
  end if;

  if p_operation = 'listar' then
    if args <> '{}'::jsonb then return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'DATOS_INVALIDOS'); end if;
    return jsonb_build_object('ok', true, 'status', 200, 'codigo', 'LISTADO',
      'perfiles', coalesce((select jsonb_agg(jsonb_build_object(
          'professionalId', pa.id, 'dentistId', d.id, 'nombre', d.name, 'activo', d.is_active,
          'cuentaAcademica', public.dentaia_cuenta_academica(pa.user_id),
          'elegible', public.dentaia_cuenta_academica(pa.user_id) and public.dentist_real_profile_eligible(d.id),
          'habilitado', public.dentist_academic_demo(d.id)) order by d.name)
        from clinical.professional_accounts pa join public.dentists d on d.id = pa.dentist_id
        where d.is_demo), '[]'::jsonb),
      'auditoria', coalesce((select jsonb_agg(evento order by evento->>'fecha' desc) from (
        select jsonb_build_object('requestId', e.request_id, 'operacion', e.operation, 'actor', au.email,
          'resultado', e.result->>'codigo', 'fecha', e.occurred_at) as evento
        from dentaia_admin_workflows.audit_events e left join auth.users au on au.id = e.actor_id
        where e.operation in ('academic_demo_enable','academic_demo_disable')
        order by e.occurred_at desc limit 50) eventos), '[]'::jsonb));
  end if;

  operation_name := case p_operation when 'habilitar' then 'academic_demo_enable' when 'desactivar' then 'academic_demo_disable' end;
  if p_request_id is null or operation_name is null then
    return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'OPERACION_INVALIDA');
  end if;
  if exists (select 1 from jsonb_each(args) e where e.key <> 'professionalId' or jsonb_typeof(e.value) is distinct from 'string')
    or coalesce(args->>'professionalId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'DATOS_INVALIDOS');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 203));
  select * into previous from dentaia_admin_workflows.audit_events where request_id = p_request_id for update;
  if found then
    if previous.actor_id = actor and previous.operation = operation_name and previous.input = args then return previous.result; end if;
    return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'SOLICITUD_REUTILIZADA');
  end if;

  select * into professional from clinical.professional_accounts where id = (args->>'professionalId')::uuid for update;
  if professional.id is null then return jsonb_build_object('ok', false, 'status', 404, 'codigo', 'PROFESIONAL_NO_ENCONTRADO'); end if;
  if professional.user_id = actor then return jsonb_build_object('ok', false, 'status', 403, 'codigo', 'AUTOACTIVACION_PROHIBIDA'); end if;
  select * into profile from public.dentists where id = professional.dentist_id for update;
  -- Nunca convierte un perfil ficticio en real ni toca perfiles reales.
  if profile.id is null or profile.is_demo is not true then
    return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'PERFIL_NO_ES_DEMO');
  end if;

  if p_operation = 'habilitar' then
    if not public.dentaia_cuenta_academica(professional.user_id) then
      return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'CUENTA_NO_ACADEMICA');
    end if;
    if public.dentist_real_profile_eligible(profile.id) is not true then
      return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'DEMO_NO_ELEGIBLE');
    end if;
    update public.dentists set is_active = true where id = profile.id and is_demo is true;
    result_value := jsonb_build_object('ok', true, 'status', 200, 'codigo', 'PERFIL_DEMO_HABILITADO');
  else
    update public.dentists set is_active = false where id = profile.id and is_demo is true;
    -- Revocación inmediata: permisos clínicos y de fotografías concedidos a este profesional.
    update clinical.clinical_access_grants g set revoked_at = now()
      from clinical.clinic_memberships m
      where m.id = g.membership_id and m.professional_id = professional.id and g.revoked_at is null;
    get diagnostics revoked = row_count;
    update public.smile_analysis_access_grants set revoked_at = now()
      where professional_id = professional.id and revoked_at is null;
    result_value := jsonb_build_object('ok', true, 'status', 200, 'codigo', 'PERFIL_DEMO_DESACTIVADO', 'permisosRevocados', revoked);
  end if;

  insert into dentaia_admin_workflows.audit_events (request_id, actor_id, operation, input, result)
    values (p_request_id, actor, operation_name, args, result_value);
  return result_value;
end;
$$;

create function public.dentaia_manage_academic_demo_v1(p_request_id uuid, p_operation text, p_args jsonb)
returns jsonb language sql volatile security invoker set search_path = '' as $$
  select dentaia_admin_workflows.manage_academic_demo_v1(p_request_id, p_operation, p_args)
$$;
revoke all on function dentaia_admin_workflows.manage_academic_demo_v1(uuid, text, jsonb),
  public.dentaia_manage_academic_demo_v1(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function dentaia_admin_workflows.manage_academic_demo_v1(uuid, text, jsonb),
  public.dentaia_manage_academic_demo_v1(uuid, text, jsonb) to authenticated;

commit;

-- Compartir evaluaciones ligado a la cita (decisión de producto del 2026-12-01).
--  * El paciente adjunta evaluaciones propias (Smile V17 o Premium DI-214) a una cita real.
--  * El odontólogo dueño las ve solo con la cita confirmada, o atendida hace menos de 30 días.
--  * Al marcar la cita atendida, si el paciente compartió evaluaciones, se registra la atención
--    DI-36 con un permiso ligado a ella y se vinculan las evaluaciones (DI-213 / DI-214).
-- Aditiva: una tabla de vínculo, funciones nuevas y una ampliación de gestionar_cita_profesional.
begin;

do $$
begin
  if to_regclass('public.appointment_requests') is null
    or to_regclass('public.smile_analyses') is null
    or to_regclass('clinical.premium_evaluations') is null
    or to_regclass('clinical.premium_grant_evaluations') is null
    or to_regclass('clinical.clinical_encounters') is null
    or to_regprocedure('public.contacto_odontologo_autorizado(uuid,boolean)') is null
    or to_regprocedure('public.gestionar_cita_profesional(uuid,text)') is null
    or to_regprocedure('clinical_service.configuration()') is null
    or to_regprocedure('storage.allow_only_operation(text)') is null then
    raise exception 'APPOINTMENT_SHARE_PREREQUISITES_MISSING';
  end if;
end $$;

create table public.appointment_shared_evaluations (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointment_requests(id) on delete cascade,
  patient_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('smile', 'premium')),
  evaluation_id uuid not null,
  consent_version text not null check (consent_version = 'cita-evaluaciones.v1'),
  shared_at timestamptz not null default now(),
  revoked_at timestamptz check (revoked_at is null or revoked_at >= shared_at),
  unique (appointment_id, kind, evaluation_id)
);
create index appointment_shared_evaluations_patient_idx on public.appointment_shared_evaluations (patient_id);
create index appointment_shared_evaluations_active_idx on public.appointment_shared_evaluations (appointment_id) where revoked_at is null;

alter table public.appointment_shared_evaluations enable row level security;
revoke all on public.appointment_shared_evaluations from public, anon, authenticated, service_role;
grant select on public.appointment_shared_evaluations to authenticated;
-- Las escrituras pasan por funciones que verifican titular, cita y evaluación.
create policy appointment_shared_evaluations_patient_read on public.appointment_shared_evaluations
  for select to authenticated using (patient_id = (select auth.uid()));

-- Evaluación propia, vigente y con su consentimiento de almacenamiento activo.
create function public.appointment_evaluation_owned(p_kind text, p_evaluation uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'smile' then exists (
      select 1 from public.smile_analyses a
      join public.smile_analysis_consents c on c.id = a.consent_id and c.patient_id = a.patient_id
      where a.id = p_evaluation and a.patient_id = p_owner and a.status = 'completed'
        and a.deleted_at is null and c.revoked_at is null)
    when 'premium' then exists (
      select 1 from clinical.premium_evaluations e
      join clinical.premium_history_consents c on c.id = e.result_consent_id and c.user_id = e.user_id
      where e.id = p_evaluation and e.user_id = p_owner and e.deleted_at is null and c.revoked_at is null)
    else false end
$$;

-- Odontólogo con rol activo en Auth y dueño verificado del perfil de la cita.
create function public.appointment_professional_owner(p_dentist uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (u.raw_app_meta_data #> '{dentaia,roles}') ? 'odontologo'
       and coalesce(u.raw_app_meta_data #>> '{dentaia,estado}', '') = 'activo'
    from auth.users u where u.id = (select auth.uid())), false)
    and public.contacto_odontologo_autorizado(p_dentist, true)
$$;

-- Ventana de visibilidad para el odontólogo: confirmada, o atendida hace menos de 30 días.
create function public.appointment_share_visible(p_status text, p_date date)
returns boolean language sql stable set search_path = '' as $$
  select p_status = 'confirmed'
    or (p_status = 'completed' and p_date >= (now() at time zone 'America/Lima')::date - 30)
$$;

create function public.share_evaluations_with_appointment(p_appointment_id uuid, p_items jsonb, p_accepted boolean)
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
  if not found or cita.user_id <> actor or cita.is_demo or cita.status not in ('requested', 'confirmed') then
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

create function public.unshare_appointment_evaluation(p_share_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  share public.appointment_shared_evaluations%rowtype;
  professional uuid;
begin
  update public.appointment_shared_evaluations set revoked_at = coalesce(revoked_at, now())
    where id = p_share_id and patient_id = actor
    returning * into share;
  if not found then raise exception 'APPOINTMENT_SHARE_FORBIDDEN' using errcode = '42501'; end if;
  -- Retira también el alcance clínico creado al atender esa cita.
  select pa.id into professional from public.appointment_requests r
    join clinical.professional_accounts pa on pa.dentist_id = r.dentist_id
    where r.id = share.appointment_id;
  if share.kind = 'smile' and professional is not null then
    update public.smile_analysis_access_grants set revoked_at = coalesce(revoked_at, now())
      where analysis_id = share.evaluation_id and patient_id = actor and professional_id = professional;
  elsif share.kind = 'premium' and professional is not null then
    delete from clinical.premium_grant_evaluations x
      using clinical.clinical_access_grants g, clinical.clinic_memberships m
      where x.grant_id = g.id and g.membership_id = m.id and m.professional_id = professional
        and x.user_id = actor and x.evaluation_id = share.evaluation_id;
  end if;
end;
$$;

create function public.appointment_evaluations_for_professional(p_appointment_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cita public.appointment_requests%rowtype;
  total integer;
begin
  select * into cita from public.appointment_requests where id = p_appointment_id;
  if not found or cita.is_demo or not public.appointment_professional_owner(cita.dentist_id) then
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

-- Recuento por cita para el resumen del panel, sin exponer contenido clínico.
create function public.appointment_share_counts_for_professional(p_dentist_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.appointment_professional_owner(p_dentist_id) then
    raise exception 'APPOINTMENT_SHARE_FORBIDDEN' using errcode = '42501';
  end if;
  return coalesce((select jsonb_object_agg(appointment_id::text, total) from (
    select s.appointment_id, count(*) as total
    from public.appointment_shared_evaluations s
    join public.appointment_requests r on r.id = s.appointment_id
    where r.dentist_id = p_dentist_id and not r.is_demo and s.revoked_at is null
      and r.status in ('requested', 'confirmed', 'completed')
      and public.appointment_evaluation_owned(s.kind, s.evaluation_id, s.patient_id)
    group by s.appointment_id) counts), '{}'::jsonb);
end;
$$;

-- Foto y máscara Smile adjuntas: descarga autenticada, nunca firma de URL ni listado.
create function public.appointment_smile_photo_allowed(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.appointment_shared_evaluations s
    join public.smile_analyses a on a.id = s.evaluation_id and s.kind = 'smile'
    join public.appointment_requests r on r.id = s.appointment_id
    where (a.original_object_path = object_name or a.overlay_object_path = object_name)
      and object_name like a.patient_id::text || '/%'
      and s.revoked_at is null and not r.is_demo
      and public.appointment_share_visible(r.status, r.preferred_date)
      and public.appointment_evaluation_owned('smile', a.id, s.patient_id)
      and public.appointment_professional_owner(r.dentist_id))
$$;
create policy appointment_smile_photo on storage.objects for select to authenticated
  using (bucket_id = 'smile-analysis-private' and storage.allow_only_operation('object.get_authenticated')
    and public.appointment_smile_photo_allowed(name));

-- Atención DI-36 al completar una cita con evaluaciones compartidas.
create function clinical_service.appointment_clinical_link(p_appointment_id uuid, p_actor uuid)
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
  if not found or cita.status <> 'completed' or cita.is_demo then return jsonb_build_object('linked', false, 'reason', 'not_completed'); end if;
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
  if not found or v_cita.is_demo or
     not public.contacto_odontologo_autorizado(v_cita.dentist_id,true) then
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

revoke all on function public.appointment_evaluation_owned(text, uuid, uuid),
  public.appointment_professional_owner(uuid), public.appointment_share_visible(text, date),
  public.share_evaluations_with_appointment(uuid, jsonb, boolean), public.unshare_appointment_evaluation(uuid),
  public.appointment_evaluations_for_professional(uuid), public.appointment_share_counts_for_professional(uuid),
  public.appointment_smile_photo_allowed(text), clinical_service.appointment_clinical_link(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.share_evaluations_with_appointment(uuid, jsonb, boolean),
  public.unshare_appointment_evaluation(uuid), public.appointment_evaluations_for_professional(uuid),
  public.appointment_share_counts_for_professional(uuid), public.appointment_smile_photo_allowed(text)
  to authenticated;
revoke all on function public.gestionar_cita_profesional(uuid, text) from public, anon, authenticated;
grant execute on function public.gestionar_cita_profesional(uuid, text) to authenticated;

commit;

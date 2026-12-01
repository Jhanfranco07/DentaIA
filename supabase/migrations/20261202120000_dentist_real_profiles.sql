-- Perfiles de odontólogos reales y su gestión desde el panel de administración (decisión del 2026-12-01).
-- dentists_is_demo_check = CHECK (is_demo) impedía cualquier perfil real, aunque las citas reales
-- (20261122181000) y los flujos de administración (20261105220152) los esperan.
--  * Regla: un perfil real ACTIVO exige profesional verificado y membresía vigente. Se comprueba al
--    final de la transacción (trigger de restricción diferido, SECURITY DEFINER) para que habilitar el
--    perfil y vincular la membresía puedan ocurrir juntos reutilizando manage_clinic_membership_v1.
--  * manage_professionals_v1: listar (datos, credenciales, membresías, real/demo y trazabilidad),
--    registrar, verificar, habilitar y desactivar. Solo superusuario activo con MFA reciente
--    (admin_session_valid), idempotente por request_id y con auditoría inmutable.
begin;

do $$
begin
  if to_regclass('public.dentists') is null
    or to_regclass('clinical.professional_accounts') is null
    or to_regclass('clinical.professional_verifications') is null
    or to_regclass('clinical.clinic_memberships') is null
    or to_regclass('clinical.clinical_access_audit') is null
    or to_regclass('dentaia_admin_workflows.audit_events') is null
    or to_regprocedure('dentaia_admin_workflows.admin_session_valid()') is null
    or to_regprocedure('dentaia_admin_workflows.manage_clinic_membership_v1(uuid,text,uuid,uuid,uuid)') is null then
    raise exception 'DENTIST_REAL_PROFILE_PREREQUISITES_MISSING';
  end if;
end $$;

-- El contrato administrativo compartido debe devolver false, nunca NULL.
create or replace function dentaia_admin_workflows.admin_session_valid()
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid := auth.uid(); claims jsonb := auth.jwt(); session_uuid uuid;
  account auth.users; metadata jsonb;
begin
  if actor is null or jsonb_typeof(claims) is distinct from 'object'
    or claims->>'sub' is distinct from actor::text
    or claims->>'role' is distinct from 'authenticated' or claims->>'aal' is distinct from 'aal2'
    or coalesce(claims->>'exp','') !~ '^[0-9]{1,11}$'
    or (claims->>'exp')::bigint <= extract(epoch from clock_timestamp())
    or coalesce(claims->>'session_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    return false;
  end if;
  session_uuid := (claims->>'session_id')::uuid;
  select u.* into account from auth.users u where u.id = actor;
  metadata := account.raw_app_meta_data->'dentaia';
  return coalesce(account.id is not null and account.aud = 'authenticated' and account.is_anonymous is false
    and account.confirmed_at is not null and account.deleted_at is null
    and (account.banned_until is null or account.banned_until <= clock_timestamp())
    and jsonb_typeof(metadata) = 'object' and metadata->>'version' = '1' and metadata->>'estado' = 'activo'
    and jsonb_typeof(metadata->'roles') = 'array' and (metadata->'roles') ? 'superusuario'
    and exists (
      select 1 from auth.sessions s
      join auth.mfa_factors f on f.id = s.factor_id and f.user_id = s.user_id
      join auth.mfa_amr_claims amr on amr.session_id = s.id
      where s.id = session_uuid and s.user_id = actor and s.aal::text = 'aal2'
        and (s.not_after is null or s.not_after > clock_timestamp())
        and f.status::text = 'verified' and f.factor_type::text = 'totp'
        and amr.authentication_method = 'totp' and amr.updated_at > clock_timestamp() - interval '5 minutes'
    ), false);
end $$;

-- Predicado reducido: se evalúa también en cada lectura pública, de modo que la
-- expiración de una membresía no depende de un cron ni de otra escritura.
create function public.dentist_real_profile_eligible(p_dentist_id uuid)
returns boolean language sql volatile security definer set search_path = '' as $$
  select exists (
    select 1 from clinical.professional_accounts pa
    join auth.users u on u.id = pa.user_id
    join clinical.clinic_memberships m on m.professional_id = pa.id
    join clinical.clinics c on c.id = m.clinic_id
    where pa.dentist_id = p_dentist_id and pa.status = 'verified'
      and u.aud = 'authenticated' and u.is_anonymous is false
      and u.confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= clock_timestamp())
      and u.raw_app_meta_data #>> '{dentaia,version}' = '1'
      and u.raw_app_meta_data #>> '{dentaia,estado}' = 'activo'
      and jsonb_typeof(u.raw_app_meta_data #> '{dentaia,roles}') = 'array'
      and (u.raw_app_meta_data #> '{dentaia,roles}') ? 'odontologo'
      and (select v.decision from clinical.professional_verifications v
        where v.professional_id = pa.id order by v.reviewed_at desc, v.id desc limit 1) = 'approved'
      and c.status = 'active' and m.status = 'active'
      and m.valid_from <= clock_timestamp() and (m.valid_until is null or m.valid_until > clock_timestamp())
  )
$$;
revoke all on function public.dentist_real_profile_eligible(uuid) from public, anon, authenticated, service_role;
grant execute on function public.dentist_real_profile_eligible(uuid) to anon, authenticated;

-- Guardián: lee el estado vigente del perfil al cerrar la transacción.
create function public.dentist_real_profile_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  current_row public.dentists;
begin
  select * into current_row from public.dentists where id = new.id;
  if found and current_row.is_demo is false and current_row.is_active is true
    and public.dentist_real_profile_eligible(current_row.id) is not true then
    raise exception 'PERFIL_REAL_REQUIERE_PROFESIONAL_VERIFICADO' using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function public.dentist_real_profile_guard() from public, anon, authenticated, service_role;
create constraint trigger dentist_real_profile_guard after insert or update of is_demo, is_active on public.dentists
  deferrable initially deferred for each row execute function public.dentist_real_profile_guard();

alter table public.dentists drop constraint dentists_is_demo_check;
alter table public.dentists alter column consultation_price drop not null;
-- Las claves de servidor no sustituyen la aprobación humana con MFA y auditoría.
revoke insert, update, delete, truncate, references, trigger on public.dentists from anon, authenticated, service_role;
drop policy dentists_read on public.dentists;
create policy dentists_read on public.dentists for select to anon, authenticated
  using (is_active and (is_demo or public.dentist_real_profile_eligible(id)));

alter table dentaia_admin_workflows.audit_events drop constraint audit_events_operation_check;
alter table dentaia_admin_workflows.audit_events add constraint audit_events_operation_check
  check (operation in ('membership_link','membership_revoke','review_moderate','report_moderate',
    'professional_register','professional_verify','dentist_profile_enable','dentist_profile_disable'));

create function dentaia_admin_workflows.manage_professionals_v1(p_request_id uuid, p_operation text, p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
set lock_timeout = '3s' set statement_timeout = '8s' as $$
declare
  actor uuid := auth.uid();
  args jsonb := coalesce(p_args, '{}'::jsonb);
  operation_name text;
  previous dentaia_admin_workflows.audit_events;
  result_value jsonb;
  account auth.users;
  professional clinical.professional_accounts;
  dentist_id uuid;
  professional_id uuid;
  membership_result jsonb;
  active_membership boolean;
  display_name text;
begin
  if dentaia_admin_workflows.admin_session_valid() is not true then
    return jsonb_build_object('ok', false, 'status', 403, 'codigo', 'ROL_O_MFA_INSUFICIENTE');
  end if;
  if jsonb_typeof(args) is distinct from 'object' or octet_length(args::text) > 4096
    or (p_operation = 'listar' and args <> '{}'::jsonb) then
    return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'DATOS_INVALIDOS');
  end if;

  if p_operation = 'listar' then
    return jsonb_build_object('ok', true, 'status', 200, 'codigo', 'LISTADO',
      'profesionales', coalesce((
        select jsonb_agg(item order by item->>'nombre') from (
          select jsonb_build_object(
            'userId', u.id, 'email', u.email, 'nombre', coalesce(pr.full_name, d.name, u.email, 'Cuenta sin nombre'),
            'estadoCuenta', u.raw_app_meta_data->'dentaia'->>'estado',
            'cuentaConfirmada', u.confirmed_at is not null,
            'professionalId', pa.id, 'estadoProfesional', pa.status,
            'dentistId', d.id, 'perfil', case when d.id is null then null else jsonb_build_object(
              'nombre', d.name, 'especialidad', d.specialty, 'distrito', d.district,
              'esDemo', d.is_demo, 'activo', d.is_active) end,
            'credenciales', coalesce((select jsonb_agg(jsonb_build_object('decision', v.decision, 'referencia', v.reference,
                'motivo', v.reason, 'fecha', v.reviewed_at, 'revisor', rv.email) order by v.reviewed_at desc, v.id desc)
              from clinical.professional_verifications v left join auth.users rv on rv.id = v.reviewed_by
              where v.professional_id = pa.id), '[]'::jsonb),
            'membresias', coalesce((select jsonb_agg(jsonb_build_object('membershipId', m.id, 'clinicId', c.id, 'clinica', c.name,
                'estado', m.status, 'desde', m.valid_from, 'hasta', m.valid_until,
                'vigente', m.status = 'active' and m.valid_from <= clock_timestamp() and (m.valid_until is null or m.valid_until > clock_timestamp()))
                order by m.valid_from desc)
              from clinical.clinic_memberships m join clinical.clinics c on c.id = m.clinic_id
              where m.professional_id = pa.id), '[]'::jsonb)
          ) as item
          from auth.users u
          left join clinical.professional_accounts pa on pa.user_id = u.id
          left join public.dentists d on d.id = pa.dentist_id
          left join public.profiles pr on pr.id = u.id
          where u.deleted_at is null and (pa.id is not null
            or coalesce(u.raw_app_meta_data->'dentaia'->'roles', '[]'::jsonb) ? 'odontologo')
        ) filas), '[]'::jsonb),
      'perfilesDemo', (select count(*) from public.dentists where is_demo),
      'clinicas', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.name, 'ubicacion', c.location) order by c.name)
        from clinical.clinics c where c.status = 'active'), '[]'::jsonb),
      'auditoria', coalesce((select jsonb_agg(evento order by evento->>'fecha' desc) from (
        select jsonb_build_object('requestId', e.request_id, 'operacion', e.operation, 'actor', au.email,
          'entrada', e.input, 'resultado', e.result->>'codigo', 'fecha', e.occurred_at) as evento
        from dentaia_admin_workflows.audit_events e left join auth.users au on au.id = e.actor_id
        where e.operation in ('professional_register','professional_verify','dentist_profile_enable','dentist_profile_disable','membership_link','membership_revoke')
        order by e.occurred_at desc limit 100) eventos), '[]'::jsonb));
  end if;

  operation_name := case p_operation when 'registrar' then 'professional_register' when 'verificar' then 'professional_verify'
    when 'habilitar' then 'dentist_profile_enable' when 'desactivar' then 'dentist_profile_disable' end;
  if p_request_id is null or operation_name is null or jsonb_typeof(args) <> 'object' or octet_length(args::text) > 4096 then
    return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'OPERACION_INVALIDA');
  end if;
  if exists (select 1 from jsonb_each(args) e where jsonb_typeof(e.value) is distinct from 'string'
    or not (e.key = any(case p_operation
      when 'registrar' then array['userId','nombre','especialidad','distrito']
      when 'verificar' then array['professionalId','decision','referencia','motivo']
      when 'habilitar' then array['professionalId','clinicId']
      else array['professionalId'] end))) then
    return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'DATOS_INVALIDOS');
  end if;
  if args ? 'clinicId' and coalesce(args->>'clinicId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'DATOS_INVALIDOS');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 131));
  select * into previous from dentaia_admin_workflows.audit_events where request_id = p_request_id for update;
  if found then
    if previous.actor_id = actor and previous.operation = operation_name and previous.input = args then return previous.result; end if;
    return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'SOLICITUD_REUTILIZADA');
  end if;

  if p_operation = 'registrar' then
    if coalesce(args->>'userId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or length(btrim(coalesce(args->>'nombre', ''))) not between 3 and 120
      or length(btrim(coalesce(args->>'especialidad', ''))) not between 3 and 80
      or length(btrim(coalesce(args->>'distrito', ''))) not between 2 and 80 then
      return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'DATOS_INVALIDOS');
    end if;
    select * into account from auth.users where id = (args->>'userId')::uuid for update;
    if account.id is null or account.deleted_at is not null or account.confirmed_at is null
      or account.aud is distinct from 'authenticated' or account.is_anonymous is not false
      or (account.banned_until is not null and account.banned_until > clock_timestamp())
      or account.raw_app_meta_data #>> '{dentaia,version}' is distinct from '1'
      or jsonb_typeof(account.raw_app_meta_data #> '{dentaia,roles}') is distinct from 'array'
      or account.raw_app_meta_data->'dentaia'->>'estado' is distinct from 'activo'
      or not (coalesce(account.raw_app_meta_data->'dentaia'->'roles', '[]'::jsonb) ? 'odontologo') then
      return jsonb_build_object('ok', false, 'status', 403, 'codigo', 'CUENTA_NO_ELEGIBLE');
    end if;
    if exists (select 1 from clinical.professional_accounts where user_id = account.id) then
      return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'PROFESIONAL_YA_REGISTRADO');
    end if;
    display_name := btrim(args->>'nombre');
    -- Perfil real e inactivo: no aparece en el directorio hasta habilitarlo.
    insert into public.dentists (slug, name, specialty, district, consultation_price, initials, avatar_color, description, is_demo, is_active)
      values ('prof-' || replace(gen_random_uuid()::text, '-', ''), display_name, btrim(args->>'especialidad'), btrim(args->>'distrito'), null,
        upper(left(regexp_replace(display_name, '^(Dra?\.?\s+)', '', 'i'), 2)), '#135965',
        'Perfil profesional de odontología.', false, false)
      returning id into dentist_id;
    insert into clinical.professional_accounts (user_id, dentist_id, status) values (account.id, dentist_id, 'pending')
      returning id into professional_id;
    result_value := jsonb_build_object('ok', true, 'status', 200, 'codigo', 'PROFESIONAL_REGISTRADO',
      'professionalId', professional_id, 'dentistId', dentist_id);

  else
    if coalesce(args->>'professionalId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'DATOS_INVALIDOS');
    end if;
    select * into professional from clinical.professional_accounts where id = (args->>'professionalId')::uuid for update;
    if professional.id is null then return jsonb_build_object('ok', false, 'status', 404, 'codigo', 'PROFESIONAL_NO_ENCONTRADO'); end if;
    if exists (select 1 from public.dentists where id = professional.dentist_id and is_demo is true) then
      return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'PERFIL_DEMO_NO_MODIFICABLE');
    end if;

    if p_operation = 'verificar' then
      if coalesce(args->>'decision', '') not in ('approved', 'rejected') or length(btrim(coalesce(args->>'referencia', ''))) not between 3 and 300
        or length(btrim(coalesce(args->>'motivo', ''))) not between 3 and 1000 then
        return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'DATOS_INVALIDOS');
      end if;
      if professional.user_id = actor then
        return jsonb_build_object('ok', false, 'status', 403, 'codigo', 'AUTOVERIFICACION_PROHIBIDA');
      end if;
      insert into clinical.professional_verifications (professional_id, reviewed_by, decision, reference, reason)
        values (professional.id, actor, args->>'decision', btrim(args->>'referencia'), btrim(args->>'motivo'));
      if args->>'decision' = 'approved' then
        update clinical.professional_accounts set status = 'verified' where id = professional.id;
      else
        update clinical.professional_accounts set status = case when status = 'verified' then 'suspended' else 'pending' end where id = professional.id;
        update public.dentists set is_active = false where id = professional.dentist_id and is_demo is false;
      end if;
      insert into clinical.clinical_access_audit (request_id, actor_user_id, operation, outcome, reason_code)
        values (p_request_id, actor, 'verify_professional', 'allowed', case when args->>'decision' = 'approved' then 'PROFESSIONAL_APPROVED' else 'PROFESSIONAL_REJECTED' end);
      result_value := jsonb_build_object('ok', true, 'status', 200,
        'codigo', case when args->>'decision' = 'approved' then 'PROFESIONAL_VERIFICADO' else 'PROFESIONAL_RECHAZADO' end);

    elsif p_operation = 'habilitar' then
      if professional.status <> 'verified' or professional.dentist_id is null then
        return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'PROFESIONAL_NO_VERIFICADO');
      end if;
      update public.dentists set is_demo = false, is_active = true where id = professional.dentist_id;
      select exists (select 1 from clinical.clinic_memberships m where m.professional_id = professional.id and m.status = 'active'
        and (not (args ? 'clinicId') or m.clinic_id = (args->>'clinicId')::uuid)
        and m.valid_from <= clock_timestamp() and (m.valid_until is null or m.valid_until > clock_timestamp())) into active_membership;
      if not active_membership then
        if coalesce(args->>'clinicId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
          raise exception 'MEMBRESIA_REQUERIDA' using errcode = 'P0001';
        end if;
        -- Reutiliza el flujo existente de membresías, con su propia auditoría.
        membership_result := dentaia_admin_workflows.manage_clinic_membership_v1(gen_random_uuid(), 'vincular', professional.id, (args->>'clinicId')::uuid, null);
        if membership_result->>'ok' is distinct from 'true' then
          raise exception 'MEMBRESIA_NO_VINCULADA:%', membership_result->>'codigo' using errcode = 'P0001';
        end if;
      end if;
      if public.dentist_real_profile_eligible(professional.dentist_id) is not true then
        raise exception 'MEMBRESIA_REQUERIDA' using errcode = 'P0001';
      end if;
      result_value := jsonb_build_object('ok', true, 'status', 200, 'codigo', 'PERFIL_HABILITADO');

    else
      update public.dentists set is_active = false where id = professional.dentist_id and is_demo is false;
      result_value := jsonb_build_object('ok', true, 'status', 200, 'codigo', 'PERFIL_DESACTIVADO');
    end if;
  end if;

  insert into dentaia_admin_workflows.audit_events (request_id, actor_id, operation, input, result)
    values (p_request_id, actor, operation_name, args, result_value);
  return result_value;
exception
  when raise_exception then
    if sqlerrm = 'MEMBRESIA_REQUERIDA' then
      return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'MEMBRESIA_REQUERIDA');
    elsif sqlerrm like 'MEMBRESIA_NO_VINCULADA:%' then
      return jsonb_build_object('ok', false, 'status', 409, 'codigo', split_part(sqlerrm, ':', 2));
    end if;
    raise;
  when check_violation then
    return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'OPERACION_NO_PERMITIDA');
end;
$$;

create function public.dentaia_manage_professionals_v1(p_request_id uuid, p_operation text, p_args jsonb)
returns jsonb language sql volatile security invoker set search_path = '' as $$
  select dentaia_admin_workflows.manage_professionals_v1(p_request_id, p_operation, p_args)
$$;

revoke all on function dentaia_admin_workflows.manage_professionals_v1(uuid, text, jsonb),
  public.dentaia_manage_professionals_v1(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function dentaia_admin_workflows.manage_professionals_v1(uuid, text, jsonb),
  public.dentaia_manage_professionals_v1(uuid, text, jsonb) to authenticated;

-- Los canales y las citas comparten la misma elegibilidad fresca.
create or replace function public.contacto_odontologo_autorizado(p_dentist_id uuid, p_propietario boolean)
returns boolean language sql volatile security definer set search_path = '' as $$
  select public.dentist_real_profile_eligible(p_dentist_id) and exists (
    select 1 from public.dentists d join clinical.professional_accounts pa on pa.dentist_id = d.id
    where d.id = p_dentist_id and d.is_active is true and d.is_demo is false
      and (p_propietario is false or (p_propietario is true and pa.user_id = auth.uid()))
  )
$$;
revoke all on function public.contacto_odontologo_autorizado(uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.contacto_odontologo_autorizado(uuid,boolean) to anon, authenticated;

-- Restrictiva: se combina con la política original de sedes (incluida su clínica).
do $$ begin
  if to_regclass('public.dentist_public_locations') is not null then
    execute 'create policy dentist_locations_professional_eligible on public.dentist_public_locations as restrictive
      for select to anon, authenticated using (public.contacto_odontologo_autorizado(dentist_id, false))';
  end if;
end $$;

-- Bloqueos de filas hasta COMMIT: una revocación/suspensión concurrente no puede
-- intercalarse entre la validación y la creación de una nueva solicitud real.
create function public.dentist_appointment_eligibility_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_demo is false then
    perform 1 from auth.users u join clinical.professional_accounts pa on pa.user_id = u.id
      where pa.dentist_id = new.dentist_id for share of u, pa;
    perform 1 from public.dentists d where d.id = new.dentist_id for share;
    perform 1 from clinical.clinic_memberships m
      join clinical.professional_accounts pa on pa.id = m.professional_id
      join clinical.clinics c on c.id = m.clinic_id
      where pa.dentist_id = new.dentist_id for share of m, c;
    if public.contacto_odontologo_autorizado(new.dentist_id, false) is not true then
      raise exception 'PROFESIONAL_NO_ELEGIBLE' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.dentist_appointment_eligibility_guard() from public, anon, authenticated, service_role;
create trigger dentist_appointment_eligibility_guard before insert on public.appointment_requests
  for each row execute function public.dentist_appointment_eligibility_guard();

commit;

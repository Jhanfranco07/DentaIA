-- Perfiles de odontólogos reales (decisión del 2026-12-01).
-- La restricción original dentists_is_demo_check = CHECK (is_demo) impedía cualquier perfil real,
-- aunque las citas reales (20261122181000) y los flujos de administración (20261105220152) los esperan.
-- Se sustituye por una regla más estricta: un perfil real ACTIVO exige un profesional verificado con
-- membresía vigente. La activación solo la hace un superusuario con MFA reciente, con auditoría inmutable.
begin;

do $$
begin
  if to_regclass('public.dentists') is null
    or to_regclass('clinical.professional_accounts') is null
    or to_regclass('clinical.clinic_memberships') is null
    or to_regclass('dentaia_admin_workflows.audit_events') is null
    or to_regprocedure('dentaia_admin_workflows.admin_session_valid()') is null then
    raise exception 'DENTIST_REAL_PROFILE_PREREQUISITES_MISSING';
  end if;
end $$;

-- Un perfil real activo requiere un profesional verificado y una membresía vigente.
create function public.dentist_real_profile_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_demo is false and new.is_active is true and not exists (
    select 1 from clinical.professional_accounts pa
    join clinical.clinic_memberships m on m.professional_id = pa.id
    where pa.dentist_id = new.id and pa.status = 'verified' and m.status = 'active'
      and m.valid_from <= now() and (m.valid_until is null or m.valid_until > now())
  ) then
    raise exception 'PERFIL_REAL_REQUIERE_PROFESIONAL_VERIFICADO' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.dentist_real_profile_guard() from public, anon, authenticated, service_role;
create trigger dentist_real_profile_guard before insert or update of is_demo, is_active on public.dentists
  for each row execute function public.dentist_real_profile_guard();

alter table public.dentists drop constraint dentists_is_demo_check;

alter table dentaia_admin_workflows.audit_events drop constraint audit_events_operation_check;
alter table dentaia_admin_workflows.audit_events add constraint audit_events_operation_check
  check (operation in ('membership_link','membership_revoke','review_moderate','report_moderate','dentist_real_profile'));

create function dentaia_admin_workflows.set_dentist_real_profile_v1(p_request_id uuid, p_dentist_id uuid, p_active boolean)
returns jsonb language plpgsql volatile security definer set search_path = ''
set lock_timeout = '3s' set statement_timeout = '8s' as $$
declare
  actor uuid := auth.uid();
  input_value jsonb := jsonb_build_object('dentistId', p_dentist_id, 'active', p_active);
  previous dentaia_admin_workflows.audit_events;
  result_value jsonb;
begin
  if not dentaia_admin_workflows.admin_session_valid() then
    return jsonb_build_object('ok', false, 'status', 403, 'codigo', 'ROL_O_MFA_INSUFICIENTE');
  end if;
  if p_request_id is null or p_dentist_id is null or p_active is null then
    return jsonb_build_object('ok', false, 'status', 400, 'codigo', 'OPERACION_INVALIDA');
  end if;
  select * into previous from dentaia_admin_workflows.audit_events where request_id = p_request_id for update;
  if found then
    if previous.actor_id = actor and previous.operation = 'dentist_real_profile' and previous.input = input_value then
      return previous.result;
    end if;
    return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'SOLICITUD_REUTILIZADA');
  end if;
  perform 1 from public.dentists where id = p_dentist_id for update;
  if not found then return jsonb_build_object('ok', false, 'status', 404, 'codigo', 'PERFIL_NO_ENCONTRADO'); end if;
  begin
    update public.dentists set is_demo = false, is_active = p_active where id = p_dentist_id;
  exception when check_violation then
    return jsonb_build_object('ok', false, 'status', 409, 'codigo', 'PERFIL_REAL_REQUIERE_PROFESIONAL_VERIFICADO');
  end;
  result_value := jsonb_build_object('ok', true, 'status', 200, 'codigo', case when p_active then 'PERFIL_REAL_ACTIVO' else 'PERFIL_REAL_INACTIVO' end);
  insert into dentaia_admin_workflows.audit_events (request_id, actor_id, operation, input, result)
    values (p_request_id, actor, 'dentist_real_profile', input_value, result_value);
  return result_value;
end;
$$;

create function public.dentaia_set_dentist_real_profile_v1(p_request_id uuid, p_dentist_id uuid, p_active boolean)
returns jsonb language sql volatile security invoker set search_path = '' as $$
  select dentaia_admin_workflows.set_dentist_real_profile_v1(p_request_id, p_dentist_id, p_active)
$$;

revoke all on function dentaia_admin_workflows.set_dentist_real_profile_v1(uuid, uuid, boolean),
  public.dentaia_set_dentist_real_profile_v1(uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant usage on schema dentaia_admin_workflows to authenticated;
grant execute on function dentaia_admin_workflows.set_dentist_real_profile_v1(uuid, uuid, boolean),
  public.dentaia_set_dentist_real_profile_v1(uuid, uuid, boolean) to authenticated;

commit;

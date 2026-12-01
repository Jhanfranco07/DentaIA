-- Persistencia idempotente de Smile V17 sobre el historial existente (20261117150501).
-- Aditiva: no crea tablas nuevas ni cambia las políticas de lectura existentes.
--  * operation_id: un reintento del mismo análisis devuelve la fila guardada sin repetir la inferencia.
--  * delete_smile_analysis: el paciente retira su evaluación; queda una marca sin datos clínicos.
--  * share_smile_analysis_with_clinical_grant: compartir solo sobre una concesión DI-36 vigente del
--    propio paciente; reutiliza smile_analysis_access_grants, que ya consumen DI-213 y sus políticas.
begin;

do $$
begin
  if to_regclass('public.smile_analyses') is null
    or to_regclass('public.smile_analysis_access_grants') is null
    or to_regclass('clinical.clinical_access_grants') is null
    or to_regclass('clinical.clinic_memberships') is null
    or to_regclass('clinical.patient_records') is null
    or to_regclass('clinical.professional_accounts') is null
    or to_regprocedure('clinical_service.configuration()') is null then
    raise exception 'SMILE_PERSISTENCE_PREREQUISITES_MISSING';
  end if;
end $$;

alter table public.smile_analyses add column operation_id uuid;

create unique index smile_analyses_patient_operation_idx
  on public.smile_analyses (patient_id, operation_id)
  where operation_id is not null;

create function public.delete_smile_analysis(p_analysis_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  previous record;
begin
  if actor is null or p_analysis_id is null then
    raise exception 'SMILE_ANALYSIS_NOT_FOUND_OR_FORBIDDEN' using errcode = '42501';
  end if;
  select a.id, a.original_object_path, a.overlay_object_path into previous
  from public.smile_analyses a
  where a.id = p_analysis_id and a.patient_id = actor and a.deleted_at is null
  for update;
  if not found then
    raise exception 'SMILE_ANALYSIS_NOT_FOUND_OR_FORBIDDEN' using errcode = '42501';
  end if;
  update public.smile_analysis_access_grants
    set revoked_at = coalesce(revoked_at, now())
    where analysis_id = previous.id and patient_id = actor;
  update public.smile_analyses
    set status = 'deleted', deleted_at = now(), deletion_reason = 'patient_request',
        technical_result = '{}'::jsonb, educational_explanation = null, explanation_source = null,
        original_object_path = null, overlay_object_path = null,
        original_mime_type = null, original_size_bytes = null
    where id = previous.id;
  -- Las rutas se devuelven para que el BFF borre los objetos con el JWT del propio paciente.
  return jsonb_build_object('original', previous.original_object_path, 'overlay', previous.overlay_object_path);
end;
$$;

create function public.share_smile_analysis_with_clinical_grant(p_analysis_id uuid, p_clinical_grant_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  cfg jsonb := clinical_service.configuration();
  clinical_grant record;
  professional uuid;
  result_id uuid;
begin
  if actor is null or p_analysis_id is null or p_clinical_grant_id is null or cfg->>'enabled' is distinct from 'true' then
    raise exception 'SMILE_GRANT_FORBIDDEN' using errcode = '42501';
  end if;
  select g.id, g.membership_id, g.expires_at into clinical_grant
  from clinical.clinical_access_grants g
  join clinical.patient_records r on r.id = g.patient_id
  where g.id = p_clinical_grant_id and r.user_id = actor and r.status = 'active'
    and g.revoked_at is null and g.granted_at <= clock_timestamp() and g.expires_at > clock_timestamp()
    and g.purpose = cfg->>'purpose' and g.policy_version = cfg->>'policyVersion'
  for share of g;
  if not found then
    raise exception 'SMILE_GRANT_FORBIDDEN' using errcode = '42501';
  end if;
  select p.id into professional
  from clinical.clinic_memberships m
  join clinical.professional_accounts p on p.id = m.professional_id
  where m.id = clinical_grant.membership_id and m.status = 'active' and p.status = 'verified';
  if professional is null then
    raise exception 'SMILE_GRANT_FORBIDDEN' using errcode = '42501';
  end if;
  insert into public.smile_analysis_access_grants (analysis_id, patient_id, professional_id, expires_at)
  select a.id, a.patient_id, professional, least(clinical_grant.expires_at, clock_timestamp() + interval '90 days')
  from public.smile_analyses a
  join public.smile_analysis_consents c on c.id = a.consent_id and c.patient_id = a.patient_id
  where a.id = p_analysis_id and a.patient_id = actor and a.status = 'completed'
    and a.deleted_at is null and c.revoked_at is null
  on conflict (analysis_id, professional_id) do update
    set expires_at = excluded.expires_at, granted_at = now(), revoked_at = null
  returning id into result_id;
  if result_id is null then
    raise exception 'SMILE_GRANT_FORBIDDEN' using errcode = '42501';
  end if;
  return result_id;
end;
$$;

revoke all on function public.delete_smile_analysis(uuid),
  public.share_smile_analysis_with_clinical_grant(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_smile_analysis(uuid),
  public.share_smile_analysis_with_clinical_grant(uuid, uuid)
  to authenticated;

commit;

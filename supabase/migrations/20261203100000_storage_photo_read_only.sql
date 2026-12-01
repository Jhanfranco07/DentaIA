-- Fotografías clínicas en Storage: la política del odontograma debe poder evaluarse en solo lectura.
-- Storage evalúa las políticas SELECT de storage.objects en una transacción de solo lectura. La versión de DI-213
-- de clinical_service.odontogram_photo_allowed llamaba a identity_context(), lock_context() y odontogram_smile(),
-- que usan SELECT ... FOR SHARE. En cuanto el profesional tenía un permiso clínico (al atender una cita), esa
-- política lanzaba un error y Storage respondía «Object not found» también para la foto autorizada por la cita.
-- Se reescribe con las MISMAS comprobaciones y sin bloqueos ni escrituras:
--  * sesión: JWT con rol authenticated, exp vigente y session_id existente y vigente en auth.sessions;
--  * identidad: cuenta confirmada, no anónima, no eliminada ni bloqueada, asignación DentaIA válida con rol odontólogo;
--  * contexto: profesional verificado, última verificación aprobada, clínica activa y membresía vigente;
--  * permiso clínico vigente con el propósito y la política de configuration() habilitada;
--  * consentimiento de almacenamiento vigente y permiso de fotografía no revocado ni vencido para ese profesional.
-- No modifica datos ni otras políticas.
begin;

do $$
begin
  if to_regprocedure('clinical_service.odontogram_photo_allowed(text)') is null
    or to_regprocedure('clinical_service.valid_assignment(jsonb)') is null
    or to_regprocedure('clinical_service.configuration()') is null then
    raise exception 'STORAGE_PHOTO_PREREQUISITES_MISSING';
  end if;
end $$;

create or replace function clinical_service.odontogram_photo_allowed(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  with claims as (select auth.jwt() as c),
  cfg as (select clinical_service.configuration() as v),
  actor as (
    select u.id from auth.users u, claims
    where u.id = auth.uid()
      and claims.c->>'role' = 'authenticated'
      and (claims.c->>'exp') ~ '^[0-9]+(\.[0-9]+)?$' and (claims.c->>'exp')::numeric > extract(epoch from clock_timestamp())
      and (claims.c->>'session_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and u.aud = 'authenticated' and u.is_anonymous is false and u.confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= clock_timestamp())
      and clinical_service.valid_assignment(u.raw_app_meta_data->'dentaia')
      and u.raw_app_meta_data->'dentaia'->'roles' @> '["odontologo"]'::jsonb
      and exists (select 1 from auth.sessions s where s.id = (claims.c->>'session_id')::uuid and s.user_id = u.id
        and (s.not_after is null or s.not_after > clock_timestamp()))
  )
  select exists (
    select 1 from public.smile_analyses a
    join clinical.patient_records r on r.user_id = a.patient_id and r.status = 'active'
    join clinical.clinical_access_grants g on g.patient_id = r.id
    join clinical.clinical_grant_resources z on z.grant_id = g.id
    join clinical.clinical_encounters e on e.id = z.encounter_id and e.patient_id = r.id
    join clinical.clinic_memberships m on m.id = g.membership_id
    join clinical.professional_accounts p on p.id = m.professional_id
    join clinical.clinics c on c.id = m.clinic_id
    join actor on actor.id = p.user_id
    cross join cfg
    where a.original_object_path = object_name and a.status = 'completed' and a.deleted_at is null
      and object_name like a.patient_id::text || '/%'
      and g.revoked_at is null and g.granted_at <= clock_timestamp() and g.expires_at > clock_timestamp()
      and cfg.v->>'enabled' = 'true'
      and g.purpose = cfg.v->>'purpose' and g.policy_version = cfg.v->>'policyVersion'
      -- Contexto profesional (equivalente a lock_context, sin FOR SHARE).
      and p.status = 'verified' and c.status = 'active'
      and m.status = 'active' and m.valid_from <= clock_timestamp() and (m.valid_until is null or m.valid_until > clock_timestamp())
      and (select v.decision from clinical.professional_verifications v where v.professional_id = p.id
           order by v.reviewed_at desc, v.id desc limit 1) = 'approved'
      -- Fotografía compartida con este profesional (equivalente a odontogram_smile, sin FOR SHARE).
      and exists (
        select 1 from public.smile_analysis_consents sc
        join public.smile_analysis_access_grants sg on sg.analysis_id = a.id and sg.patient_id = a.patient_id
        where sc.id = a.consent_id and sc.patient_id = a.patient_id
          and sc.purpose = 'smile_analysis_storage' and sc.revoked_at is null and sc.accepted_at <= clock_timestamp()
          and sg.professional_id = p.id and sg.revoked_at is null
          and sg.granted_at <= clock_timestamp() and sg.expires_at > clock_timestamp())
  )
$$;
revoke all on function clinical_service.odontogram_photo_allowed(text) from public, anon, authenticated, service_role;
grant execute on function clinical_service.odontogram_photo_allowed(text) to authenticated;

commit;

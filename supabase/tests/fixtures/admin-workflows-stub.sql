-- Stub QA del esquema de 20261105220152 (depende de PostGIS). Mismo contrato que usa la migración de
-- perfiles reales: tabla de auditoría con su CHECK y admin_session_valid(). Solo arnés desechable.
ALTER TABLE public.dentists ADD CONSTRAINT dentists_is_demo_check CHECK (is_demo);
CREATE SCHEMA dentaia_admin_workflows;
GRANT USAGE ON SCHEMA dentaia_admin_workflows TO authenticated;
CREATE TABLE dentaia_admin_workflows.audit_events (
  request_id uuid PRIMARY KEY, actor_id uuid NOT NULL REFERENCES auth.users(id),
  operation text NOT NULL CONSTRAINT audit_events_operation_check CHECK (operation IN ('membership_link','membership_revoke','review_moderate','report_moderate')),
  input jsonb NOT NULL, result jsonb NOT NULL, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION dentaia_admin_workflows.admin_session_valid() RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(current_setting('qa.admin', true), '') = 'si'
$$;

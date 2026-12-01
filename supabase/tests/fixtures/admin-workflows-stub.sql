-- Stub QA del esquema de 20261105220152 (depende de PostGIS). Reproduce el contrato que usa la gestión de
-- profesionales: auditoría con su CHECK, admin_session_valid() y la rama 'vincular' de membresías con las
-- mismas precondiciones. Solo arnés desechable.
ALTER TABLE public.dentists ADD CONSTRAINT dentists_is_demo_check CHECK (is_demo);
ALTER TABLE public.dentists ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE auth.sessions ADD COLUMN aal text, ADD COLUMN factor_id uuid;
CREATE TABLE auth.mfa_factors (id uuid PRIMARY KEY, user_id uuid, status text, factor_type text);
CREATE TABLE auth.mfa_amr_claims (session_id uuid, authentication_method text, updated_at timestamptz);
ALTER TABLE public.dentists ADD COLUMN IF NOT EXISTS slug text, ADD COLUMN IF NOT EXISTS specialty text,
  ADD COLUMN IF NOT EXISTS district text, ADD COLUMN IF NOT EXISTS consultation_price numeric(10,2),
  ADD COLUMN IF NOT EXISTS initials text, ADD COLUMN IF NOT EXISTS avatar_color text, ADD COLUMN IF NOT EXISTS description text;
CREATE SCHEMA dentaia_admin_workflows;
GRANT USAGE ON SCHEMA dentaia_admin_workflows TO authenticated;
CREATE TABLE dentaia_admin_workflows.audit_events (
  request_id uuid PRIMARY KEY, actor_id uuid NOT NULL REFERENCES auth.users(id),
  operation text NOT NULL CONSTRAINT audit_events_operation_check CHECK (operation IN ('membership_link','membership_revoke','review_moderate','report_moderate')),
  input jsonb NOT NULL, result jsonb NOT NULL, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE dentaia_admin_workflows.audit_events ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION dentaia_admin_workflows.admin_session_valid() RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(current_setting('qa.admin', true), '') = 'si'
$$;
CREATE FUNCTION dentaia_admin_workflows.manage_clinic_membership_v1(p_request_id uuid, p_operation text, p_professional_id uuid, p_clinic_id uuid, p_membership_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE professional clinical.professional_accounts; dentist public.dentists; membership uuid; result_value jsonb;
BEGIN
  IF NOT dentaia_admin_workflows.admin_session_valid() THEN RETURN jsonb_build_object('ok',false,'status',403,'codigo','ROL_O_MFA_INSUFICIENTE'); END IF;
  IF p_operation <> 'vincular' THEN RETURN jsonb_build_object('ok',false,'status',400,'codigo','OPERACION_INVALIDA'); END IF;
  SELECT * INTO professional FROM clinical.professional_accounts WHERE id = p_professional_id FOR UPDATE;
  SELECT * INTO dentist FROM public.dentists WHERE id = professional.dentist_id;
  IF professional.id IS NULL OR professional.status <> 'verified' OR dentist.is_active IS NOT TRUE OR dentist.is_demo IS NOT FALSE
    OR NOT EXISTS (SELECT 1 FROM clinical.clinics WHERE id = p_clinic_id AND status = 'active') THEN
    RETURN jsonb_build_object('ok',false,'status',403,'codigo','PROFESIONAL_O_CLINICA_NO_ELEGIBLE');
  END IF;
  INSERT INTO clinical.clinic_memberships (clinic_id, professional_id, status, valid_from) VALUES (p_clinic_id, p_professional_id, 'active', clock_timestamp()) RETURNING id INTO membership;
  result_value := jsonb_build_object('ok',true,'status',200,'codigo','MEMBRESIA_VINCULADA','membershipId',membership);
  INSERT INTO dentaia_admin_workflows.audit_events (request_id, actor_id, operation, input, result)
    VALUES (p_request_id, auth.uid(), 'membership_link', jsonb_build_object('professionalId', p_professional_id, 'clinicId', p_clinic_id), result_value);
  RETURN result_value;
END $$;

-- Contratos mínimos del MVP (20261025150315) que necesitan las migraciones de citas, Premium y DI-214
-- en el arnés de PostgreSQL vacío. Solo QA desechable; se aplica después de di213-auth-storage.sql.
-- Idempotente frente a versiones del fixture base que ya incluyan dependencias de DI-214 (PR #129):
-- las tablas mínimas del fixture se sustituyen por los contratos que usan las migraciones reales.
DROP TABLE IF EXISTS public.dental_photos, public.patient_consents, public.premium_subscriptions CASCADE;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;

ALTER TABLE public.dentists
  ADD COLUMN name text NOT NULL DEFAULT 'Odontólogo',
  ADD COLUMN is_demo boolean NOT NULL DEFAULT false,
  ADD COLUMN is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.dentists ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.dentists TO anon, authenticated;
CREATE POLICY dentists_read ON public.dentists FOR SELECT TO anon, authenticated USING (is_active);

ALTER TABLE storage.objects ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();

CREATE TABLE public.appointment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  dentist_id uuid NOT NULL REFERENCES public.dentists(id),
  contact_name text NOT NULL, contact_email text NOT NULL,
  preferred_date date NOT NULL, preferred_time time,
  message text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'requested',
  is_demo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointment_requests_status_check CHECK (status IN ('requested','cancelled')),
  CONSTRAINT appointment_requests_is_demo_check CHECK (is_demo)
);
ALTER TABLE public.appointment_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.appointment_requests TO authenticated;
CREATE POLICY requests_read ON public.appointment_requests FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.patient_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  revoked_at timestamptz,
  UNIQUE (user_id, id)
);
CREATE TABLE public.dental_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_id uuid NOT NULL,
  object_path text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  FOREIGN KEY (user_id, consent_id) REFERENCES public.patient_consents(user_id, id)
);
ALTER TABLE public.patient_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dental_photos ENABLE ROW LEVEL SECURITY;

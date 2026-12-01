BEGIN;
INSERT INTO clinical.clinical_access_grants (id,patient_id,membership_id,purpose,policy_version,expires_at)
VALUES (public.di213_id(55),public.di213_id(31),public.di213_id(23),'qa-di213','qa-v1',now()+interval '1 hour');
INSERT INTO clinical.clinical_grant_resources (grant_id,encounter_id) VALUES (public.di213_id(55),public.di213_id(41));
INSERT INTO clinical.premium_history_consents(id,user_id,purpose,version)
VALUES (public.di213_id(81),public.di213_id(1),'premium_history_results','di214.v1');
INSERT INTO clinical.premium_evaluations(user_id,id,evaluated_at,result_consent_id,result)
SELECT public.di213_id(1), public.di213_id(n), now(), public.di213_id(81),
  '{"schema_version":"dentaia.premium-vision-result.v1","provider":{"id":"rf-detr-premium"},"model":{"version":"qa"},"evaluation":{"status":"evaluated","detections":[{}, {}, {}],"limitations":["Requiere revisión profesional"]}}'
FROM (VALUES (82),(83)) e(n);
INSERT INTO clinical.premium_grant_evaluations(grant_id,user_id,evaluation_id,share_photo)
VALUES (public.di213_id(55),public.di213_id(1),public.di213_id(82),false);

CREATE FUNCTION public.di213_premium_review(n integer, evaluation integer, observation text, decision text) RETURNS jsonb
LANGUAGE sql AS $$
 SELECT CASE WHEN decision = 'dismissed' THEN public.access_clinical_odontogram(
   public.di213_id(31), public.di213_id(23), public.di213_id(n),
   jsonb_build_object('encounterId',public.di213_id(41),'record',NULL,
     'review',jsonb_build_object('analysisId',public.di213_id(evaluation),'key',observation,'decision',decision)))
 ELSE public.di213_call(n,41,11,'incisal',NULL,
   jsonb_build_object('analysisId',public.di213_id(evaluation),'key',observation,'decision',decision)) END
$$;

SET LOCAL ROLE authenticated;
SELECT public.di213_actor(3);
DO $$ DECLARE chart jsonb := public.access_clinical_odontogram(public.di213_id(31),public.di213_id(23))->'data';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(chart->'analyses') a
     WHERE a->>'id'=public.di213_id(82)::text AND a->>'source'='premium-vision' AND NOT (a ? 'path'))
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(chart->'analyses') a WHERE a->>'id'=public.di213_id(83)::text)
  THEN RAISE EXCEPTION 'Evaluación Premium compartida o aislamiento incorrecto'; END IF;
END $$;
SELECT public.di213_assert(public.di213_premium_review(84,83,'detection:0','accepted'),403);
SELECT public.di213_assert(public.di213_premium_review(84,82,'detection:3','accepted'),403);
SELECT public.di213_assert(public.di213_premium_review(84,82,'detection:0','accepted'),201);
SELECT public.di213_assert(public.di213_premium_review(84,82,'detection:0','accepted'),201);
SELECT public.di213_assert(public.di213_premium_review(85,82,'detection:1','corrected'),201);
SELECT public.di213_assert(public.di213_premium_review(86,82,'detection:2','dismissed'),201);
SELECT public.di213_assert(public.di213_premium_review(87,82,'detection:0','accepted'),409);
SELECT public.di213_assert(public.access_clinical_odontogram(public.di213_id(32),public.di213_id(23)),403);
RESET ROLE;

DO $$ BEGIN
  IF (SELECT count(*) FROM clinical.odontogram_events WHERE analysis_id=public.di213_id(82)) <> 3
    OR NOT EXISTS (SELECT 1 FROM clinical.odontogram_events WHERE id=public.di213_id(84)
      AND tooth=11 AND surface='incisal' AND source_meta->>'engine'='Premium Vision')
    OR NOT EXISTS (SELECT 1 FROM clinical.odontogram_events WHERE id=public.di213_id(86)
      AND tooth IS NULL AND decision='dismissed')
  THEN RAISE EXCEPTION 'Persistencia o trazabilidad incorrecta'; END IF;
END $$;

UPDATE clinical.premium_history_consents SET revoked_at=clock_timestamp() WHERE id=public.di213_id(81);
SET LOCAL ROLE authenticated;
SELECT public.di213_actor(3);
SELECT public.di213_assert(public.di213_premium_review(87,82,'detection:0','accepted'),403);
DO $$ DECLARE data jsonb := public.access_clinical_odontogram(public.di213_id(31),public.di213_id(23))->'data';
BEGIN
  IF jsonb_array_length(data->'analyses') <> 0 OR jsonb_array_length(data->'reviews') <> 0 THEN
    RAISE EXCEPTION 'Evaluación accesible tras retirar consentimiento';
  END IF;
END $$;
ROLLBACK;

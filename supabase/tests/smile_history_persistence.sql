-- Persistencia Smile V17: idempotencia, compartición sobre DI-36 y retirada por el paciente.
-- Se ejecuta después de supabase/tests/di213_odontograma.sql en el arnés scripts/qa-di213-postgres.mjs
-- y reutiliza sus identidades sintéticas (paciente 1 y 2, odontólogo 3 verificado en la membresía 23).

CREATE FUNCTION public.smile_qa_expect_denied(statement text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
  RAISE EXCEPTION 'SMILE_QA: se esperaba denegación para %', statement;
EXCEPTION WHEN insufficient_privilege THEN NULL;
END
$$;
GRANT EXECUTE ON FUNCTION public.smile_qa_expect_denied(text) TO authenticated;

DO $$ BEGIN
  IF has_function_privilege('anon','public.delete_smile_analysis(uuid)','EXECUTE')
    OR has_function_privilege('anon','public.share_smile_analysis_with_clinical_grant(uuid,uuid)','EXECUTE')
    OR has_function_privilege('service_role','public.share_smile_analysis_with_clinical_grant(uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.share_smile_analysis_with_clinical_grant(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'SMILE_QA: privilegios de función inesperados';
  END IF;
END $$;

INSERT INTO public.smile_analysis_consents(id,patient_id,consent_version) VALUES(public.di213_id(201),public.di213_id(2),'qa-v1');
INSERT INTO public.smile_analyses(id,patient_id,consent_id,operation_id,engine_version,status,technical_result,original_object_path,overlay_object_path)
VALUES
  (public.di213_id(202),public.di213_id(2),public.di213_id(201),public.di213_id(203),'qa','completed','{"result":{"regions":[]}}',
    public.di213_id(2)::text||'/'||public.di213_id(202)::text||'/original.jpg',public.di213_id(2)::text||'/'||public.di213_id(202)::text||'/overlay.png'),
  (public.di213_id(204),public.di213_id(2),public.di213_id(201),NULL,'qa','not_evaluable','{"result":{"regions":[]}}',NULL,NULL);

-- Un mismo operation_id por paciente solo puede existir una vez.
DO $$ BEGIN
  INSERT INTO public.smile_analyses(patient_id,consent_id,operation_id,engine_version,status,technical_result)
  VALUES(public.di213_id(2),public.di213_id(201),public.di213_id(203),'qa','completed','{}');
  RAISE EXCEPTION 'SMILE_QA: operation_id duplicado aceptado';
EXCEPTION WHEN unique_violation THEN NULL;
END $$;

INSERT INTO clinical.clinical_access_grants (id,patient_id,membership_id,purpose,policy_version,expires_at)
VALUES (public.di213_id(205),public.di213_id(32),public.di213_id(23),'qa-di213','qa-v1',now()+interval '2 hours'),
  (public.di213_id(206),public.di213_id(32),public.di213_id(23),'qa-di213','qa-v1',now()+interval '2 hours'),
  (public.di213_id(207),public.di213_id(31),public.di213_id(23),'qa-di213','qa-v1',now()+interval '2 hours'),
  (public.di213_id(208),public.di213_id(32),public.di213_id(23),'otro-proposito','qa-v1',now()+interval '2 hours');
UPDATE clinical.clinical_access_grants SET revoked_at=now() WHERE id=public.di213_id(206);

SET ROLE authenticated;
SELECT public.di213_actor(2);
-- Concesión ajena, revocada, de otro propósito o análisis no evaluable: denegado.
SELECT public.smile_qa_expect_denied(format('SELECT public.share_smile_analysis_with_clinical_grant(%L,%L)',public.di213_id(202),public.di213_id(207)));
SELECT public.smile_qa_expect_denied(format('SELECT public.share_smile_analysis_with_clinical_grant(%L,%L)',public.di213_id(202),public.di213_id(206)));
SELECT public.smile_qa_expect_denied(format('SELECT public.share_smile_analysis_with_clinical_grant(%L,%L)',public.di213_id(202),public.di213_id(208)));
SELECT public.smile_qa_expect_denied(format('SELECT public.share_smile_analysis_with_clinical_grant(%L,%L)',public.di213_id(204),public.di213_id(205)));
-- Compartición válida, idempotente y limitada a la vigencia de la concesión clínica.
SELECT public.share_smile_analysis_with_clinical_grant(public.di213_id(202),public.di213_id(205));
SELECT public.share_smile_analysis_with_clinical_grant(public.di213_id(202),public.di213_id(205));
DO $$ BEGIN
  IF (SELECT count(*) FROM public.smile_analysis_access_grants WHERE analysis_id=public.di213_id(202) AND revoked_at IS NULL
      AND professional_id=public.di213_id(13) AND expires_at <= now()+interval '2 hours') <> 1 THEN
    RAISE EXCEPTION 'SMILE_QA: alcance compartido incorrecto';
  END IF;
END $$;

-- Otro paciente no puede compartir ni borrar evaluaciones ajenas.
SELECT public.di213_actor(1);
SELECT public.smile_qa_expect_denied(format('SELECT public.share_smile_analysis_with_clinical_grant(%L,%L)',public.di213_id(202),public.di213_id(207)));
SELECT public.smile_qa_expect_denied(format('SELECT public.delete_smile_analysis(%L)',public.di213_id(202)));

-- El odontólogo de la concesión lee la evaluación compartida mediante la política existente.
SELECT public.di213_actor(3);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.smile_analyses WHERE id=public.di213_id(202)) THEN
    RAISE EXCEPTION 'SMILE_QA: el odontólogo autorizado no ve la evaluación compartida';
  END IF;
  IF EXISTS (SELECT 1 FROM public.smile_analyses WHERE id=public.di213_id(204)) THEN
    RAISE EXCEPTION 'SMILE_QA: el odontólogo ve una evaluación no compartida';
  END IF;
END $$;

-- La retirada borra la carga clínica, revoca el alcance y conserva la marca de idempotencia.
SELECT public.di213_actor(2);
DO $$ DECLARE paths jsonb := public.delete_smile_analysis(public.di213_id(202));
BEGIN
  IF paths->>'original' IS DISTINCT FROM public.di213_id(2)::text||'/'||public.di213_id(202)::text||'/original.jpg'
    OR paths->>'overlay' IS NULL THEN RAISE EXCEPTION 'SMILE_QA: rutas de retirada incorrectas %', paths; END IF;
END $$;
SELECT public.smile_qa_expect_denied(format('SELECT public.delete_smile_analysis(%L)',public.di213_id(202)));
SELECT public.smile_qa_expect_denied(format('SELECT public.share_smile_analysis_with_clinical_grant(%L,%L)',public.di213_id(202),public.di213_id(205)));
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.smile_analyses WHERE id=public.di213_id(202) AND status='deleted'
      AND technical_result='{}'::jsonb AND original_object_path IS NULL AND operation_id=public.di213_id(203)) THEN
    RAISE EXCEPTION 'SMILE_QA: la retirada no conserva una marca sin datos';
  END IF;
END $$;
SELECT public.di213_actor(3);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.smile_analyses WHERE id=public.di213_id(202)) THEN
    RAISE EXCEPTION 'SMILE_QA: evaluación retirada visible para el odontólogo';
  END IF;
END $$;
RESET ROLE;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.smile_analysis_access_grants WHERE analysis_id=public.di213_id(202) AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'SMILE_QA: la retirada no revocó el alcance';
  END IF;
END $$;

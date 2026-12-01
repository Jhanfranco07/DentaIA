-- Extiende DI-213 a evaluaciones compartidas de DI-214.
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $$
DECLARE previous_constraint name;
BEGIN
  SELECT conname INTO STRICT previous_constraint FROM pg_constraint
    WHERE conrelid = 'clinical.odontogram_events'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%^region:%';
  EXECUTE format('ALTER TABLE clinical.odontogram_events DROP CONSTRAINT %I', previous_constraint);
END $$;

ALTER TABLE clinical.odontogram_events ADD CONSTRAINT odontogram_review_reference CHECK (
  (analysis_id IS NULL AND observation_key IS NULL AND decision IS NULL AND tooth IS NOT NULL)
  OR (analysis_id IS NOT NULL AND observation_key IS NOT NULL
    AND observation_key ~ '^(region:[1-9][0-9]{0,8}|detection:(0|[1-9][0-9]{0,4}))$'
    AND decision IS NOT NULL AND ((decision IN ('accepted','corrected') AND tooth IS NOT NULL)
      OR (decision = 'dismissed' AND tooth IS NULL)))
);

-- Se llama únicamente desde el RPC clínico con las concesiones ya bloqueadas.
CREATE FUNCTION clinical_service.odontogram_premium(p_owner uuid, p_patient uuid, p_grants uuid[], p_evaluation uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path = '' AS $$
BEGIN
  -- Comparte el bloqueo de DI-214 con revocación de consentimiento, borrado y
  -- retirada de evaluaciones. No confiere acceso a fotografías.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('di214:' || p_owner::text, 0));
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'date', e.evaluated_at, 'version', e.result#>>'{schema_version}',
      'source', 'premium-vision', 'result', e.result
    ) ORDER BY e.evaluated_at DESC, e.id), '[]'::jsonb)
    FROM (
      SELECT e.id, e.evaluated_at, e.result FROM clinical.premium_evaluations e
      JOIN clinical.premium_history_consents c ON c.user_id=e.user_id AND c.id=e.result_consent_id
      WHERE e.user_id=p_owner AND e.deleted_at IS NULL AND c.revoked_at IS NULL
        AND c.purpose='premium_history_results'
        AND e.result->>'schema_version'='dentaia.premium-vision-result.v1'
        AND (p_evaluation IS NULL OR e.id=p_evaluation)
        AND EXISTS (
          SELECT 1 FROM clinical.premium_grant_evaluations x
          JOIN clinical.clinical_access_grants g ON g.id=x.grant_id
          JOIN clinical.clinical_grant_resources r ON r.grant_id=g.id
          JOIN clinical.clinical_encounters a ON a.id=r.encounter_id
          WHERE x.user_id=e.user_id AND x.evaluation_id=e.id AND g.id=ANY(p_grants)
            AND g.patient_id=p_patient AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
            AND a.patient_id=p_patient AND a.status='recorded'
        )
      ORDER BY e.evaluated_at DESC, e.id LIMIT 12
    ) e
  );
END;
$$;
REVOKE ALL ON FUNCTION clinical_service.odontogram_premium(uuid,uuid,uuid[],uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION clinical_service.odontogram_premium(uuid,uuid,uuid[],uuid) TO dentaia_clinical_executor;

CREATE OR REPLACE FUNCTION clinical_service.odontogram(p_patient uuid, p_membership uuid, p_id uuid, p_payload jsonb, p_photo uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
DECLARE
  request_id uuid := gen_random_uuid();
  actor uuid;
  operation text := CASE WHEN p_id IS NOT NULL THEN 'register_clinical' WHEN p_photo IS NOT NULL THEN 'read_document' ELSE 'read_history' END;
  config jsonb := clinical_service.configuration();
  identity jsonb;
  ctx jsonb;
  owner_id uuid;
  grant_ids uuid[] := ARRAY[]::uuid[];
  encounter_ids uuid[];
  g record;
  encounter uuid;
  existing clinical.odontogram_events%ROWTYPE;
  request_hash bytea;
  rec jsonb;
  review jsonb;
  source jsonb;
  result_json jsonb;
  region_key text;
  analysis uuid;
  is_premium boolean := false;
  replaces uuid;
  model_rows jsonb := '[]'::jsonb;
  output jsonb;
BEGIN
  IF config->>'enabled' IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('ok',false,'status',503,'requestId',request_id);
  END IF;
  identity := clinical_service.identity_context();
  IF identity->>'ok' IS DISTINCT FROM 'true' THEN
    RETURN clinical_service.reject_request(request_id,actor,NULL,operation,'INVALID_SESSION',401);
  END IF;
  actor := (identity->>'userId')::uuid;
  IF NOT (identity->'roles' @> '["odontologo"]'::jsonb) THEN
    RETURN clinical_service.reject_request(request_id,actor,NULL,operation,'ROLE_REQUIRED');
  END IF;
  ctx := clinical_service.lock_context(p_membership, actor);
  IF ctx->>'ok' IS DISTINCT FROM 'true' THEN
    RETURN clinical_service.reject_request(request_id,actor,NULL,operation,'CONTEXT_UNAVAILABLE');
  END IF;
  SELECT user_id INTO owner_id FROM clinical.patient_records WHERE id = p_patient AND status = 'active' FOR SHARE;
  IF owner_id IS NULL OR owner_id = actor THEN
    RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'NO_AUTHORIZED_SCOPE');
  END IF;
  FOR g IN SELECT id FROM clinical.clinical_access_grants
    WHERE patient_id = p_patient AND membership_id = p_membership AND revoked_at IS NULL
      AND granted_at <= clock_timestamp() AND expires_at > clock_timestamp()
      AND purpose = config->>'purpose' AND policy_version = config->>'policyVersion'
    ORDER BY id FOR SHARE LOOP
    grant_ids := array_append(grant_ids,g.id);
  END LOOP;
  SELECT array_agg(DISTINCT r.encounter_id) INTO encounter_ids
    FROM clinical.clinical_grant_resources r JOIN clinical.clinical_encounters e ON e.id = r.encounter_id
    WHERE r.grant_id = ANY(grant_ids) AND e.patient_id = p_patient;
  IF encounter_ids IS NULL THEN
    RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'NO_AUTHORIZED_SCOPE');
  END IF;

  IF p_id IS NOT NULL THEN
    IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text) > 8192 THEN
      RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'INVALID_INPUT',400);
    END IF;
    request_hash := sha256(convert_to(p_payload::text,'UTF8'));
    encounter := (p_payload->>'encounterId')::uuid;
    PERFORM 1 FROM clinical.clinical_encounters e WHERE e.id = encounter AND e.id = ANY(encounter_ids)
      AND e.patient_id = p_patient AND e.membership_id = p_membership AND e.status = 'recorded'
      AND NOT EXISTS (SELECT 1 FROM clinical.clinical_encounters x WHERE x.replaces_id = e.id) FOR UPDATE;
    IF NOT FOUND THEN
      RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'NO_WRITE_SCOPE');
    END IF;
    rec := nullif(p_payload->'record', 'null'::jsonb);
    review := nullif(p_payload->'review', 'null'::jsonb);
    IF (rec IS NULL AND review IS NULL) OR (rec IS NOT NULL AND jsonb_typeof(rec) <> 'object')
      OR (review IS NOT NULL AND jsonb_typeof(review) <> 'object') THEN
      RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'INVALID_INPUT',400);
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_patient::text || ':' || p_membership::text, 213));
    SELECT * INTO existing FROM clinical.odontogram_events WHERE id = p_id;
    IF FOUND THEN
      IF existing.encounter_id <> encounter OR existing.request_hash IS DISTINCT FROM request_hash THEN
        RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'WRITE_CONFLICT',409);
      END IF;
    ELSE
      IF review IS NOT NULL THEN
        analysis := (review->>'analysisId')::uuid;
        region_key := review->>'key';
        is_premium := coalesce(region_key ~ '^detection:(0|[1-9][0-9]{0,4})$', false);
        IF is_premium THEN
          source := clinical_service.odontogram_premium(owner_id, p_patient, grant_ids, analysis)->0;
          result_json := source->'result';
          IF analysis IS NULL OR source IS NULL OR NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(result_json#>'{evaluation,detections}')='array'
              THEN result_json#>'{evaluation,detections}' ELSE '[]'::jsonb END) WITH ORDINALITY AS d(item, n)
            WHERE 'detection:' || (n - 1)::text = region_key
          ) THEN
            RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'NO_OBSERVATION_SCOPE');
          END IF;
        ELSE
          source := clinical_service.odontogram_smile(owner_id,(ctx->>'professionalId')::uuid,analysis)->0;
          result_json := coalesce(source->'result'->'result',source->'result');
          IF analysis IS NULL OR source IS NULL OR region_key IS NULL OR NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(result_json->'regions') = 'array'
              THEN result_json->'regions' ELSE '[]'::jsonb END) r
            WHERE 'region:' || (r->>'region_id') = region_key AND r->'evaluable' = 'true'::jsonb
              AND r->>'level' IN ('Leve','Moderado','Intenso')
          ) THEN
            RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'NO_OBSERVATION_SCOPE');
          END IF;
        END IF;
        IF EXISTS (SELECT 1 FROM clinical.odontogram_events v JOIN clinical.clinical_encounters e ON e.id=v.encounter_id
          WHERE e.patient_id=p_patient AND e.membership_id=p_membership AND v.analysis_id=analysis AND v.observation_key=region_key) THEN
          RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'WRITE_CONFLICT',409);
        END IF;
      END IF;
      IF rec IS NOT NULL THEN
        replaces := (rec->>'replacesId')::uuid;
        IF replaces IS NOT NULL AND (NOT EXISTS (SELECT 1 FROM clinical.odontogram_events v
          WHERE v.id = replaces AND v.tooth IS NOT NULL AND v.encounter_id = encounter)
          OR EXISTS (SELECT 1 FROM clinical.odontogram_events WHERE replaces_id = replaces)) THEN
          RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'WRITE_CONFLICT',409);
        END IF;
        IF jsonb_typeof(rec->'tooth') IS DISTINCT FROM 'number' OR jsonb_typeof(rec->'note') IS DISTINCT FROM 'string'
          OR length(btrim(rec->>'note')) > 1000 OR ((rec->>'condition' = 'nota' OR review IS NOT NULL) AND btrim(rec->>'note') = '')
          OR length(rec->>'correctionReason') > 300 THEN
          RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'INVALID_INPUT',400);
        END IF;
      END IF;
      INSERT INTO clinical.odontogram_events(id,encounter_id,replaces_id,correction_reason,note,tooth,surface,condition,phase,analysis_id,observation_key,decision,source_meta,request_hash)
      VALUES (p_id,encounter,replaces,rec->>'correctionReason',btrim(rec->>'note'),(rec->>'tooth')::integer,rec->>'surface',rec->>'condition',rec->>'phase',
        analysis,region_key,review->>'decision',CASE WHEN source IS NOT NULL THEN jsonb_build_object(
          'date',source->'date','engine',CASE WHEN is_premium THEN 'Premium Vision' ELSE 'Smile V17' END,
          'engineVersion',source->'version','model',result_json->'model',
          'limitations',(SELECT coalesce(jsonb_agg(left(value,500)),'[]'::jsonb) FROM (
            SELECT value FROM jsonb_array_elements_text(CASE WHEN is_premium AND jsonb_typeof(result_json#>'{evaluation,limitations}')='array'
              THEN result_json#>'{evaluation,limitations}' WHEN jsonb_typeof(result_json->'limitations')='array'
              THEN result_json->'limitations' ELSE '[]'::jsonb END) LIMIT 12
          ) limited)) END,request_hash);
    END IF;
    output := jsonb_build_object('id',p_id);
  ELSIF p_photo IS NOT NULL THEN
    source := clinical_service.odontogram_smile(owner_id,(ctx->>'professionalId')::uuid,p_photo)->0;
    IF source->>'path' IS NULL THEN
      RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'NO_PHOTO_SCOPE');
    END IF;
    output := jsonb_build_object('path',source->>'path');
  ELSE
    model_rows := clinical_service.odontogram_smile(owner_id,(ctx->>'professionalId')::uuid)
      || clinical_service.odontogram_premium(owner_id, p_patient, grant_ids);
    output := jsonb_build_object(
      'patientId',p_patient,'patientName',(SELECT full_name FROM public.profiles WHERE id=owner_id),
      'encounters',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'date',e.attended_at,
        'editable',e.membership_id=p_membership AND e.status='recorded' AND NOT EXISTS (
          SELECT 1 FROM clinical.clinical_encounters x WHERE x.replaces_id=e.id)) ORDER BY e.attended_at DESC,e.id)
        FROM clinical.clinical_encounters e WHERE e.id = ANY(encounter_ids)), '[]'::jsonb),
      'records',coalesce((SELECT jsonb_agg(jsonb_build_object('id',v.id,'encounterId',v.encounter_id,'tooth',v.tooth,
        'surface',v.surface,'condition',v.condition,'phase',v.phase,'note',v.note,
        'replacesId',v.replaces_id,'correctionReason',v.correction_reason,'recordedAt',v.recorded_at,'author',pr.full_name,
        'active',e.status='recorded' AND NOT EXISTS(SELECT 1 FROM clinical.clinical_encounters x WHERE x.replaces_id=e.id)
          AND NOT EXISTS(SELECT 1 FROM clinical.odontogram_events x WHERE x.replaces_id=v.id))
        ORDER BY v.recorded_at DESC,v.id) FROM clinical.odontogram_events v
        JOIN clinical.clinical_encounters e ON e.id=v.encounter_id JOIN clinical.clinic_memberships m ON m.id=e.membership_id
        JOIN clinical.professional_accounts p ON p.id=m.professional_id LEFT JOIN public.profiles pr ON pr.id=p.user_id
        WHERE v.encounter_id = ANY(encounter_ids) AND v.tooth IS NOT NULL), '[]'::jsonb),
      'reviews',coalesce((SELECT jsonb_agg(jsonb_build_object('analysisId',v.analysis_id,'key',v.observation_key,
        'decision',v.decision,'entryId',CASE WHEN v.tooth IS NOT NULL THEN v.id END,'recordedAt',v.recorded_at) ORDER BY v.recorded_at DESC,v.id)
        FROM clinical.odontogram_events v JOIN clinical.clinical_encounters e ON e.id=v.encounter_id
        WHERE v.encounter_id=ANY(encounter_ids) AND e.membership_id=p_membership AND v.analysis_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(model_rows) a WHERE a->>'id'=v.analysis_id::text
            AND (v.observation_key LIKE 'detection:%') = (a->>'source' IS NOT DISTINCT FROM 'premium-vision'))), '[]'::jsonb),
      'analyses',model_rows);
  END IF;
  -- Si los permisos caducan durante la operación, se revierte cualquier escritura.
  IF NOT clinical_service.session_current(identity) OR EXISTS (
    SELECT 1 FROM clinical.clinical_access_grants WHERE id = ANY(grant_ids) AND expires_at <= clock_timestamp()
  ) OR NOT EXISTS (
    SELECT 1 FROM clinical.clinic_memberships WHERE id=p_membership AND (valid_until IS NULL OR valid_until > clock_timestamp())
  ) THEN
    RAISE EXCEPTION 'ODONTOGRAM_SCOPE_EXPIRED' USING ERRCODE='42501';
  END IF;
  PERFORM clinical_service.audit_event(request_id,actor,p_patient,p_membership,NULL,operation,'allowed','ODONTOGRAM_AUTHORIZED');
  RETURN jsonb_build_object('ok',true,'status',CASE WHEN p_id IS NULL THEN 200 ELSE 201 END,'requestId',request_id,'data',output);
EXCEPTION
  WHEN unique_violation THEN
    RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'WRITE_CONFLICT',409);
  WHEN check_violation OR not_null_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
    RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'INVALID_INPUT',400);
  WHEN insufficient_privilege THEN
    RETURN clinical_service.reject_request(request_id,actor,p_membership,operation,'NO_AUTHORIZED_SCOPE');
END;
$$;

COMMIT;

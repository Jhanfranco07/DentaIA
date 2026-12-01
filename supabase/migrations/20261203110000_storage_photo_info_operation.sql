-- Fotografías clínicas en Storage: admitir la operación object.get_authenticated_info.
-- Supabase Storage (1.100.x) atiende GET /storage/v1/object/authenticated/... como
-- object.get_authenticated_info (req.url /object/info/authenticated/...). Las políticas de lectura para
-- profesionales solo admitían object.get_authenticated, así que devolvían false y Storage respondía
-- «Object not found» aunque el permiso fuese válido (el paciente dueño no se veía afectado porque su política
-- no filtra por operación).
-- Se añade la operación equivalente en las tres políticas, con el MISMO bucket, el MISMO predicado de
-- autorización y los MISMOS roles. No se admite ninguna otra operación (listar, subir, mover, firmar URL...).
-- Sin cambios de datos.
begin;

do $$
begin
  if to_regprocedure('storage.allow_only_operation(text)') is null
    or to_regprocedure('public.appointment_smile_photo_allowed(text)') is null
    or to_regprocedure('clinical_service.odontogram_photo_allowed(text)') is null
    or to_regprocedure('clinical_service.premium_shared_photo_allowed(text,uuid)') is null
    or (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
        and policyname in ('appointment_smile_photo', 'odontogram_smile_photo', 'di214_shared_photo_download')) <> 3 then
    raise exception 'STORAGE_PHOTO_INFO_PREREQUISITES_MISSING';
  end if;
end $$;

alter policy appointment_smile_photo on storage.objects
  using (bucket_id = 'smile-analysis-private'
    and (storage.allow_only_operation('object.get_authenticated') or storage.allow_only_operation('object.get_authenticated_info'))
    and public.appointment_smile_photo_allowed(name));

alter policy odontogram_smile_photo on storage.objects
  using (bucket_id = 'smile-analysis-private'
    and (storage.allow_only_operation('object.get_authenticated') or storage.allow_only_operation('object.get_authenticated_info'))
    and clinical_service.odontogram_photo_allowed(name));

alter policy di214_shared_photo_download on storage.objects
  using (bucket_id = 'dental-photos'
    and (storage.allow_only_operation('object.get_authenticated') or storage.allow_only_operation('object.get_authenticated_info'))
    and clinical_service.premium_shared_photo_allowed(name, id));

commit;

# Compartir evaluaciones ligado a la cita

Decisión de producto del 2026-12-01: el paciente comparte sus evaluaciones con el odontólogo de una cita. Antes dependía de un permiso clínico DI-36 que no tenía pantalla de creación y que se mostraba como un código.

## Flujo

1. **Solicitud.** Al pedir una cita con un odontólogo real, el paciente puede adjuntar evaluaciones guardadas: Smile V17 `completed` o Premium DI-214 vigentes. El consentimiento es `cita-evaluaciones.v1`. También puede adjuntarlas después desde **Mis resultados → Compartir con mi odontólogo**, o retirarlas desde **Mis citas**.
2. **Pendiente.** El odontólogo solo ve cuántas evaluaciones hay adjuntas.
3. **Confirmada.** El odontólogo ve el contenido: métricas, regiones, detecciones, limitaciones, y la foto con máscara mediante descarga autenticada, sin URL firmada.
4. **Atendida.** `gestionar_cita_profesional('completar')` llama a `clinical_service.appointment_clinical_link`. Si hay evaluaciones compartidas y la configuración clínica está activa, crea el expediente (si falta), la atención DI-36 con la membresía del odontólogo, un permiso ligado a esa atención (30 días, limitado por `maxGrantSeconds`) y los alcances `smile_analysis_access_grants` y `premium_grant_evaluations`. Así el odontólogo confirma o corrige hallazgos en el odontograma (DI-213). El vínculo corre en una subtransacción: si falla, la cita queda atendida sin registros parciales.
5. **Rechazada o cancelada.** El odontólogo deja de verlas. Si la cita fue atendida, las ve durante 30 días.

## Datos y seguridad

- Tabla nueva: `public.appointment_shared_evaluations`. Es solo el vínculo entre cita, evaluación y consentimiento. El paciente la lee con RLS; las escrituras pasan por funciones `SECURITY DEFINER` con `search_path` vacío.
- `share_evaluations_with_appointment` y `unshare_appointment_evaluation` verifican titular, cita real activa y evaluación propia vigente con consentimiento.
- `appointment_evaluations_for_professional`, `appointment_share_counts_for_professional` y la política de Storage `appointment_smile_photo` exigen un odontólogo con rol activo y dueño verificado del perfil de la cita (`contacto_odontologo_autorizado`).
- Ninguna función nueva se concede a `anon` ni a `service_role`. Las auxiliares internas no tienen `EXECUTE` para `authenticated`.

## Panel del odontólogo

La agenda sube al principio del panel. Incluye:
- un resumen: por confirmar, próximas, atendidas en 30 días y con evaluaciones;
- filtros por estado;
- confirmación dentro de la página;
- un visor de evaluaciones adjuntas;
- un aviso tras atender para revisar el odontograma.

Las solicitudes de demostración pasan al final.

## Validación

- `node scripts/qa-citas-postgres.mjs <pglite>` aplica DI-36, Smile, citas reales, Premium, DI-213, DI-214 y la migración, y ejecuta `supabase/tests/appointment_shared_evaluations.sql`. En CI corre con PostgreSQL real.
- Pruebas Node: `src/features/profesional/agenda.test.mjs` y `src/features/solicitudes/evaluaciones-cita-modelo.test.mjs`.

## Pendiente

- Editor del perfil profesional (biografía, especialidad, foto y precio) con revisión del administrador.
- Mapa agrupado por clínica.
- Detecciones DentaDetect dentro del odontograma.

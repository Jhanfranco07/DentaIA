# Modalidad académica para odontólogos de demostración

Permite que el profesor evalúe DentaIA de punta a punta con las cuentas sintéticas de FASE8 (administrador, paciente y odontólogo) sin convertir perfiles ficticios en reales ni conceder credenciales clínicas falsas.

## Recuperación del avance

El 1 de diciembre de 2026 se revisaron `origin` (ramas, commits, PR abiertos y borradores, eventos del repositorio). Después del merge de #131 no existía ninguna rama ni PR del modo académico; el único borrador posterior era #132 (paleta visual). Por eso esta modalidad se implementó desde `main` en `feat/modo-academico-demo`.

## Problema

En Production, «Odontólogo Demo A - FASE8 FICTICIO» tenía cuenta activa, correo confirmado, estado `verified` y membresía vigente, pero el botón de activación estaba deshabilitado. Había tres bloqueos:

1. `manage_professionals_v1` rechaza perfiles demo (`PERFIL_DEMO_NO_MODIFICABLE`), y es correcto que lo haga: ese flujo publica perfiles **reales**.
2. Las citas demo solo admitían `requested`/`cancelled`, y todas las funciones de citas, adjuntos y atención exigían `is_demo = false`.
3. `clinical_service.configuration()` estaba congelada con los UUID del lote FASE8: cualquier cita o atención nueva de esas cuentas apagaba el entorno clínico completo.

## Diseño (migración `20261203090000_academic_demo_mode.sql`)

| Concepto | Definición |
|---|---|
| Cuenta académica | `app_metadata.dentaia_development.dataset = 'fase8-synthetic-v1'`, cuenta activa y confirmada. Solo Auth del servidor escribe `app_metadata`. |
| Odontólogo académico | Perfil `is_demo = true` y activo, cuya cuenta es académica y cumple la misma elegibilidad vigente de #131 (rol, verificación aprobada, membresía y clínica activas). |
| Cita académica | Cita `is_demo = true` entre un odontólogo académico y un paciente académico. |

- **Activación**: `manage_academic_demo_v1` (`listar`, `habilitar`, `desactivar`). Exige superusuario activo con MFA TOTP reciente (`admin_session_valid`), es idempotente por `request_id`, prohíbe la autoactivación y registra cada operación en `audit_events` (`academic_demo_enable` / `academic_demo_disable`). Solo cambia `is_active` de perfiles `is_demo = true`: nunca los convierte en reales.
- **Desactivar = revocar**: además de ocultar el perfil, revoca los permisos clínicos y de fotografías concedidos a ese profesional. El acceso a las citas se pierde de inmediato porque toda autorización exige un perfil académico activo.
- **Aislamiento real/demo**:
  - un paciente real no puede citarse con un odontólogo académico;
  - una cuenta académica no puede solicitar citas reales;
  - la demo de la cita debe coincidir con la del perfil (corrige la comparación `d.is_demo = is_demo`, que se resolvía contra la propia fila);
  - el entorno clínico se cierra completo si alguna atención, permiso, documento o cita mezcla cuentas académicas y reales.
- **Flujo**: confirmar, rechazar, atender y cancelar; adjuntar evaluaciones con el consentimiento `cita-evaluaciones.v1`; atención DI-36; odontograma con confirmación, corrección y descarte de hallazgos; visor 3D; retirada de evaluaciones. Usa las mismas funciones de #130 con una autorización profesional unificada (`cita_profesional_autorizada`).
- **Transiciones**: un trigger valida `requested → confirmed/declined/cancelled` y `confirmed → completed/cancelled` en todas las citas, e impide cambiar paciente, perfil o tipo. Antes, un paciente podía marcar como cancelada una cita ya atendida mediante `UPDATE` directo.
- **Entorno clínico**: `configuration()` conserva sus límites (`QA-NO-CLINICO-v1`, permisos de 24 h como máximo, `academic_shared_history_qa`) y solo se habilita para cuentas académicas. Sustituye el lote congelado por invariantes de aislamiento. La lista de usuarios de Vercel (`DENTAIA_CLINICAL_DEMO_USER_IDS`) sigue limitando el BFF.

## Interfaz

- **Administración → Profesionales**: para perfiles demo se muestra «Modalidad académica», con su estado y los botones «Habilitar para demostración académica» y «Desactivar y revocar accesos». Los controles de perfiles reales y de verificación documental no se ofrecen para perfiles demo.
- **Directorio**: muestra la sección «Directorio de demostración académica». Además, cada perfil académico lleva la etiqueta «Demostración académica · Profesional y clínica ficticios» y un enlace «Solicitar cita de práctica».
- **Solicitudes**: un perfil académico admite adjuntos con consentimiento. Si la cuenta no es de demostración, se informa de que el perfil solo atiende citas de práctica.
- **Agenda del paciente y del odontólogo**: las citas de práctica aparecen con el distintivo «Demostración académica».

## Seguridad conservada

MFA del administrador, autorización por roles en servidor y base, RLS, consentimiento del paciente, permisos clínicos con vencimiento, auditoría inmutable, revocación y aislamiento real/demo. Sin cambios en Smile V17, multimodelo Premium, Denti, Stripe, rutinas, fotografías ni historial. No se cambian contraseñas ni factores MFA.

## Pruebas

```powershell
# Ejecutar desde C:\ (con c:\ en minúscula, Vitest carga dos instancias y falla).
npm run typecheck
node scripts/ci/node-tests.mjs unitarias   # incluye Vitest
node scripts/ci/node-tests.mjs integracion
node scripts/ci/node-tests.mjs contratos
node scripts/ci/node-tests.mjs regresion
createdb dentaia_academico && node scripts/qa-modo-academico-postgres.mjs --sql | psql -d dentaia_academico -v ON_ERROR_STOP=1
```

El arnés SQL aplica la cadena clínica, #130, #131 y la migración nueva. Después ejecuta tres pruebas: la de citas reales (#130), la de perfiles reales (#131) y `supabase/tests/academic_demo_mode.sql`. Esta última cubre:

- activación con MFA, idempotencia y rechazos;
- aislamiento al solicitar;
- adjuntos con y sin consentimiento;
- confirmar, rechazar y cancelar;
- acceso ajeno denegado, incluida la foto;
- atención DI-36 con la configuración real y odontograma;
- detección de mezcla real/académica;
- revocación al desactivar;
- que el perfil demo siga sin poder convertirse en real.

Las mutaciones (entorno abierto, aislamiento al solicitar y propiedad del perfil) hacen fallar la prueba.

Playwright: `e2e/public/modo-academico-admin.spec.ts` recorre la activación y desactivación con HTTP y Auth sintéticos. Como el resto de la suite, debe ejecutarse en una copia sin `.env`.

## Fotografías en Storage (`20261203100000_storage_photo_read_only.sql`)

La validación en Production mostró que, después de atender una cita, el odontólogo ya no podía abrir la fotografía compartida («Object not found»). Storage evalúa las políticas de `storage.objects` en una transacción de solo lectura. La política del odontograma (DI-213) llamaba a funciones con `SELECT … FOR SHARE`, y en cuanto existía un permiso clínico lanzaba un error que ocultaba también la foto autorizada por la cita. El fallo afectaba igual a las citas reales.

La migración reescribe `clinical_service.odontogram_photo_allowed` con las mismas comprobaciones (sesión vigente, rol, verificación aprobada, clínica y membresía activas, permiso clínico, consentimiento y permiso de fotografía), pero sin bloqueos ni escrituras. La prueba `academic_demo_mode.sql` lo comprueba en modo solo lectura: falla sin la migración y pasa con ella.

### Operación de lectura de Storage (`20261203110000_storage_photo_info_operation.sql`)

Tras aplicar la migración anterior la foto seguía sin abrirse. Los registros de Storage (versión 1.100.1) muestran que `GET /storage/v1/object/authenticated/...` se atiende como `object.get_authenticated_info`. Las políticas de lectura para profesionales solo admitían `object.get_authenticated`, así que devolvían `false`. Al paciente dueño no le afectaba porque su política no filtra por operación.

La migración añade esa operación equivalente a `appointment_smile_photo`, `odontogram_smile_photo` y `di214_shared_photo_download`. Conservan el mismo bucket, el mismo predicado y los mismos roles, y no se admite ninguna otra operación. La prueba comprueba tres cosas:

- la foto se abre con `get_authenticated_info`;
- sigue oculta para otro odontólogo;
- otra operación (`object.list`) no la abre.

Sin la migración, la prueba falla.

## Compatibilidad y reversión

- La migración es aditiva: no borra filas ni columnas y no modifica migraciones anteriores. Los datos existentes cumplen la nueva restricción de estados (las citas demo están en `requested`/`cancelled`).
- El código anterior sigue funcionando con la base nueva, porque filtra `is_demo = false`. Las pruebas de #130 y #131 pasan después de aplicarla.
- Reversión sin pérdida de datos:
  1. Desactivar cada perfil académico con «Desactivar y revocar accesos». Esto bloquea todo acceso académico y revoca los permisos.
  2. Volver al despliegue anterior de Vercel si hace falta.
  3. No se necesita revertir la base. No se debe reinstalar la configuración congelada: con citas nuevas apagaría el entorno clínico, incluido el lote original.

## Guion de demostración

1. **Administrador** (MFA): Administración → Profesionales → «Odontologo Demo A» → «Habilitar para demostración académica».
2. **Paciente demo**:
   - Analizar tonalidad con una foto autorizada (`public/demo/`).
   - Guardar la evaluación en el historial.
   - Ir a Odontólogos y elegir el perfil académico.
   - Pulsar «Solicitar cita de práctica» con fecha de hoy y adjuntar la evaluación aceptando el consentimiento.
3. **Odontólogo demo**:
   - Panel profesional → Mis citas.
   - Confirmar la cita y pulsar «Ver evaluaciones», que muestra la foto y el resultado.
   - Marcar la cita como atendida.
   - Ir a Pacientes autorizados → Odontograma: confirmar, corregir o descartar hallazgos y abrir el visor 3D.
4. **Casos negativos**:
   - Rechazar otra solicitud.
   - Cancelar una cita desde el paciente.
   - Retirar una evaluación compartida.
   - Comprobar que el odontólogo B no ve las citas del A.
   - Desactivar el perfil desde Administración y comprobar que se revoca el acceso.

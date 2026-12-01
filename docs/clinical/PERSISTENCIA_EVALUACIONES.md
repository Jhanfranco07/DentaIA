# Persistencia de evaluaciones · Smile V17 y DentaDetect

Completa el flujo del paciente: analizar → guardar con consentimiento → consultar después en **Mis resultados** sin volver a ejecutar modelos. Reutiliza el historial Smile (20261117150501), DI-213 y DI-214. No crea tablas.

## Smile V17 (plan gratuito)

| Paso | Implementación |
| --- | --- |
| Consentimiento | Casilla opcional «Guardar en Mis resultados». Registra `smile_analysis_consents` (`smile-storage.v1`) mediante `/api/patient/smile-history`. |
| Guardado | `/api/desarrollo/dentaia-smile` con `x-dentaia-guardar: 1` y `x-dentaia-operacion: <uuid>`. El servidor guarda **el resultado que acaba de recibir de Smile** en la misma petición; el cliente nunca envía el resultado a guardar. |
| Idempotencia | `smile_analyses.operation_id` con índice único por paciente. Un reintento con la misma clave devuelve la fila guardada sin gastar el límite ni llamar al modelo. Una carrera concurrente devuelve la fila ganadora y limpia los objetos subidos. |
| Almacenamiento | Foto y máscara en `smile-analysis-private/{paciente}/{análisis}/…`, subidas con el JWT del paciente (la política exige consentimiento vigente). La fila se inserta con `service_role` porque la tabla no concede INSERT a `authenticated`; titular y consentimiento se verifican antes. |
| Consulta | `GET /api/patient/smile-history` lee filas propias (RLS). La vista reutiliza `ResultadosVisuales` con una explicación de plantilla local. No llama a Smile ni a OpenAI. |
| Retirada | `delete_smile_analysis` deja una marca sin datos clínicos, revoca alcances y devuelve las rutas para borrarlas con el JWT del paciente. |
| Odontólogo | `share_smile_analysis_with_clinical_grant` comparte solo sobre una concesión DI-36 vigente del propio paciente. El profesional se deriva de la membresía de la concesión y el alcance vence con ella (máximo 90 días). DI-213 ya lee estas evaluaciones para confirmar, corregir o descartar regiones en el odontograma. |

Solo se guardan respuestas que cumplen el contrato Smile. `not_evaluable` se conserva, pero no se comparte. Las predicciones se presentan como orientativas y no como diagnósticos.

## DentaDetect (Premium, PR #125)

DentaDetect sustituye al antiguo servicio RF-DETR de los PR #121 y #122 como proveedor del historial DI-214. No se añade otro modelo.

- `/api/premium/multimodelo` acepta las mismas cabeceras de guardado. Si el paciente no tiene el consentimiento `premium_history_results`, responde 409 antes de gastar el límite.
- `aResultadoPremium` proyecta la respuesta al contrato `dentaia.premium-vision-result.v1`. Si DentaDetect no produjo resultado, no se guarda nada (`NOT_PERSISTABLE`).
- `signAndSavePremiumEvaluation` separa de `persistPremiumVisionResult` la firma HMAC y la escritura. La ruta multimodelo ya autorizó identidad, plan, `premium_multimodel_analysis` y consentimiento temporal, así que `premium_visual_evaluation` sigue en `implemented: false`. PostgreSQL vuelve a verificar firma (Vault `di214_premium_ingest_v1`), vigencia, plan, titular y consentimiento.
- La clave de operación es el id de la evaluación DI-214: un reintento idéntico no duplica el registro.

## Pendiente

- Aplicar `20261201150000_smile_history_persistence.sql` en Supabase remoto tras verificar el historial de migraciones.
- Confirmar que `DENTAIA_PREMIUM_INGEST_HMAC_HEX` (Vercel Production) coincide con el secreto de Vault mediante un guardado real.
- Revisión odontológica de detecciones DentaDetect dentro del odontograma: el RPC de DI-213 solo admite regiones Smile. Hoy el odontólogo consulta esas evaluaciones en el historial Premium compartido y registra hallazgos manuales.

## Validación

- `node scripts/qa-di213-postgres.mjs <ruta pglite>` aplica DI-36, Smile, DI-213 y esta migración con `supabase/tests/smile_history_persistence.sql`. Cubre idempotencia, compartición, aislamiento, retirada y privilegios. En CI se ejecuta con PostgreSQL real.
- Pruebas: `src/features/analisis/smile-persistence.test.mjs`, `src/app/api/desarrollo/dentaia-smile/route.test.ts`, `src/app/api/patient/smile-history/route.test.ts` y `src/features/multimodelo/proveedor-manejador.test.ts`.

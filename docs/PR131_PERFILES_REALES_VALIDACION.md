# PR #131: perfiles profesionales y flujo administrativo

## Recuperación y alcance

Se recuperaron los tres cambios locales de Claude (291 inserciones, 75 eliminaciones) sobre `384463a`, sin descartar archivos ni modificar las variables de entorno existentes. La rama incluye los merges de #129 y #130. El 1 de diciembre de 2026 se comprobó que `20261202120000` aún no constaba en `supabase_migrations.schema_migrations` de Dental-IA (`vwmdknzjyvmsdqpepykz`). No se modificaron migraciones anteriores.

El panel incorpora «Profesionales»: consulta, búsqueda y filtro, registro pendiente, referencia y motivo documental, aprobación/rechazo, selección de clínica, activación, desactivación, vigencias y trazabilidad. Las vinculaciones adicionales/revocaciones y las sedes conservan sus secciones existentes. No se crean roles de clínica ni se conceden permisos clínicos al administrador.

## Controles implementados

- RPC autenticado y endpoint administrativo con autorización de servidor, cuenta activa, rol, MFA AAL2, factor TOTP y AMR reciente; errores privados sin caché.
- El validador compartido devuelve `false` ante metadatos ausentes, en lugar de permitir un resultado SQL `NULL`. La corrección se realiza en la migración nueva.
- Registro serializado por cuenta e idempotencia serializada por solicitud; UUID canónico, tipos y lista cerrada de campos. No se permite autoverificación.
- Los perfiles de demostración no se convierten en reales ni se verifican mediante este RPC.
- El precio inicial es desconocido (`NULL`), no una tarifa ficticia de cero. La descripción de un perfil pendiente no afirma que ya fue verificado.
- La activación vincula la primera membresía dentro de la misma transacción, reutilizando el flujo administrativo existente. El guardián diferido consulta el estado final del perfil.
- La RLS pública comprueba elegibilidad vigente: cuenta, rol, última revisión aprobada, estado profesional, clínica y membresía. Contactos, citas y sedes quedan sujetos a esa elegibilidad aunque no se escriba nuevamente en `dentists`.
- Las citas reales bloquean cuenta, profesional, perfil, membresías y clínicas hasta finalizar la transacción. La revocación o suspensión concurrente no puede intercalarse entre validación e inserción.
- Se revoca la escritura directa de perfiles también a `service_role`: la clave de servidor no sustituye al RPC con MFA y auditoría.
- Production conserva opt-in explícito: `DENTAIA_ADMIN_WORKFLOWS_ENABLED=true` y `DENTAIA_ADMIN_WORKFLOWS_PRODUCTION_ENABLED=true`, únicamente en `main`. Las sedes exigen además `DENTAIA_LOCATION_WRITES_ENABLED=true`. Estas variables no se habilitaron remotamente durante la implementación.

## Pruebas reproducibles

```powershell
npm run typecheck
node scripts/ci/node-tests.mjs unitarias
node scripts/ci/node-tests.mjs integracion
node scripts/ci/node-tests.mjs contratos
node scripts/ci/node-tests.mjs regresion
node scripts/qa-perfiles-reales-real.mjs --docker supabase_db_DentaIA-arquitectura-fase2-qa
```

El arnés real crea una base nueva desechable. Instala PostGIS y las migraciones originales de ubicaciones, administración y citas; usa el validador administrativo con sesiones, factores y AMR. No sustituye esos componentes por stubs. Los contratos mínimos de Auth/Storage son fixtures de QA, no una instalación completa de GoTrue/Storage. No toca las bases existentes ni detiene la pila local.

Comprueba `COMMIT` inseguro rechazado con SQLSTATE `23514`, activación elegible confirmada, estado final de eventos diferidos y mutación del guardián. Cinco pruebas usan conexiones simultáneas, observan un bloqueo real del INSERT y comprueban su rechazo tras confirmar revocación, suspensión, bloqueo de cuenta, pérdida del rol o clínica inactiva.

El arnés complementario `qa-perfiles-reales-postgres.mjs --sql` conserva la ruta con stub de membresías. La prueba de #130 (`qa-citas-postgres.mjs --sql`) también se ejecutó con las migraciones de #129 en su orden. CI añade el arnés real sobre una imagen PostGIS fijada por digest.

Playwright debe ejecutarse en una copia sin `.env`, como exige el aislamiento existente. La prueba nueva recorre registro, aprobación, activación con clínica, desactivación, auditoría, rechazo administrativo, móvil y tema oscuro con HTTP/Auth sintéticos. Sus capturas no constituyen evidencia de operaciones en Production. El resto del recorrido existente incluye el odontograma con BFF sintético.

## Condiciones de publicación y reversión

Validación local: TypeScript y build Next.js aprobados; 572 pruebas Node unitarias, 17 de integración, 16 de contrato y 4 de regresión aprobadas; 282 Vitest de la suite existente y 4 del endpoint nuevo aprobadas. En navegador se aprobaron las 24 pruebas existentes con un trabajador y la prueba administrativa nueva en ejecución focalizada. La primera ejecución paralela tuvo tiempos límite; no se considera una validación aprobada. Se conservaron las aserciones y se corrigieron selectores de la prueba nueva; su presupuesto de 60 segundos incluye cuatro escrituras, recargas y vistas responsive.

La autorización actualizada del usuario permite aplicar esta migración sin generar un respaldo nuevo y deja a su cargo las pruebas con cuentas de Production, incluido odontograma/3D con concesión válida. No se restablecen contraseñas ni factores. Antes de aplicar o integrar se mantienen obligatorios la compatibilidad, conservación de datos, reversión disponible y todos los controles DevSecOps del commit actual aprobados.

Proyecto Vercel verificado: `dent-ai`, `prj_MY7IdSqxVvT67t3k0BvnboofM86Q`, equipo `team_5nYXQlt51FxW9aWah59ujwYP`; dominio `dent-ai-five.vercel.app`. Verificar nuevamente el destino Supabase antes de cualquier escritura y registrar versión/hash de migración.

La reversión operativa preserva datos y auditoría:

1. Deshabilitar el opt-in de Production y desplegar esa configuración.
2. Desactivar los perfiles reales afectados mediante el RPC autenticado `desactivar`, con superusuario/MFA reciente y una solicitud única por operación.
3. Si corresponde, regresar al despliegue previo de Vercel. Mantener las correcciones de seguridad en la base; no reinstalar `CHECK(is_demo)` mientras existan perfiles reales, no borrar profesionales ni auditoría y no borrar el registro de migración.
4. Una restauración completa de datos requiere un respaldo verificado; la autorización para este despliegue acepta expresamente no generar uno nuevo. Por ello, la reversión prevista conserva datos y esquema, deshabilita escrituras y vuelve al despliegue anterior; no promete restaurar datos al instante previo a la migración.

## Obstáculos remotos detectados

La CLI inicial no pudo crear un respaldo remoto nuevo. El usuario proporcionó después la ubicación de la conexión PostgreSQL y autorizó continuar sin generar otro respaldo. Las credenciales del almacén DPAPI de cuentas sintéticas devolvieron `invalid_credentials` en Auth. No se restablecieron contraseñas ni factores, no se enviaron correos y no se publicaron credenciales ficticias. El script `qa-pr131-produccion.mjs --baseline` deja un informe sin secretos en `reports/`; exige el proyecto correcto y no realiza mutaciones de negocio.

Las pruebas reales completas administrador/paciente/odontólogo y la concesión válida para odontograma/visor 3D en Production quedan expresamente a cargo del usuario. La aplicación remota, el merge y la comprobación del SHA desplegado se realizan únicamente después de aprobar el pipeline del último commit; los controles verdes anteriores de `384463a` no acreditan estas modificaciones.

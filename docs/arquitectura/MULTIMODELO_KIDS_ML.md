# Integración multimodelo DentaIA Kids ML

Estado: **integrado detrás de interruptores apagados por defecto y validado con inferencia real** (2026-12-01, con LesionSeg apagado en Railway). Sin despliegue en producción.
Rama: `feat/integracion-multimodelo-dentaia`. Auditoría: 2026-12-01.

## 1. Inventario de modelos (servicio desplegado, `GET /v1/models`)

| Módulo | Uso en DentaIA | Ejecución remota | Checkpoint | SHA-256 (prefijo) | Licencia declarada |
|---|---|---|---|---|---|
| dentaquality_nn + reglas | Filtro de calidad previo (obligatorio) | sí | quality-v1-imagenet · epoch-0025.pt | aafc5c71 | CC BY-NC-SA 4.0 |
| dentatoothseg (Mask R-CNN) | Segmentación por diente: caja, máscara, confianza | sí | iop-v2-imagenet · step-006200.pt | 998143dc | CC BY-NC-SA 4.0 |
| dentadetect (RF-DETR Small) | Hallazgos localizados (6 clases DI-211) | sí | pretrained-rfdetr-small · checkpoint_best_ema.pth | e45f9d6e | Apache 2.0 |
| dentafdi (reglas) | Candidatos FDI, nunca asignación confirmada | sí | rules-fdi-v1 | — | propio |
| dentadepth | **No usado** (forzado a apagado; profundidad relativa, no 3D) | sí | depth-anything-v2-small | — | Apache 2.0 |
| dentagrowth | Futuro, no usado | sí | rules-growth-v1 | — | propio |
| dentalesionseg | **No se ejecuta** | **no** (`enabled: false` desde el redeploy del 2026-12-01) | — | — | sin verificar |

Dataset de entrenamiento declarado: IOP-Compass (dentición adulta). Sin validación clínica ni pediátrica.

### Hallazgos de auditoría

1. **Resuelto el 2026-12-01** con `DENTAIA_ENABLE_LESIONSEG=false` y redeploy. Hasta entonces, LesionSeg estaba habilitado y se ejecutaba en el servicio remoto (≈530 ms por petición), en contra del handoff. **La API no permite elegir modelos por solicitud**: las claves desconocidas de `request_data` se ignoran en silencio (verificado con `modules`, `enabled_modules`, `disable_modules`, `include_lesionseg` y un `analysis_mode` inválido). Por eso DentaIA no envía fotos a ese servicio hasta que exista una de las dos salidas descritas en [la propuesta de selección de modelos](../propuestas/kids-ml-seleccion-modulos/README.md): el campo `modules` o un despliegue con LesionSeg apagado.
2. El servicio ejecuta todos los modelos incluso cuando la calidad es rechazada. DentaIA descarta esas salidas.
3. La documentación Markdown del handoff no coincide con el OpenAPI real; se usó el OpenAPI desplegado (idéntico al del ZIP, v1.0.0) y respuestas reales.
4. `/health/ready` responde sin autenticación (el handoff indica lo contrario). No expone datos sensibles.
5. ToothSeg y Quality son **no comerciales** (CC BY-NC-SA 4.0): válido para la demo académica; requiere revisión legal antes de uso comercial.
6. El repositorio `ann0912/DentaIA-Kids-ML` no es accesible con la cuenta auditora: no se pudo revisar la imagen Docker ni el SHA-256 completo de los checkpoints.

## 2. Comparación RF-DETR (DentaDetect vs DI-211 / PR #121)

| | DI-211 (PR #121, draft) | DentaDetect remoto |
|---|---|---|
| Arquitectura | RF-DETR Small, 512 px, 6 clases | RF-DETR Small |
| Archivo | checkpoint_best_ema.pth | checkpoint_best_ema.pth |
| SHA-256 | `e45f9d6ee728123c37e6f3036aa541e464b2bc2110e4c6c03b684264f71c6007` (127 563 327 bytes) | prefijo `e45f9d6e` (único dato expuesto) |

Coinciden nombre y prefijo de 8 hex. **No se pudo comparar el hash completo** (repositorio ML privado). Decisión: se reutiliza el contrato `dentaia.premium-vision-result.v1` mediante el adaptador `aResultadoPremium`, y no se ejecutan ambos: en `main` el servicio RF-DETR propio sigue sin ruta activa (`premium_visual_evaluation.implemented = false`). Si se aprueba PR #121, debe elegirse un único origen de RF-DETR.

## 3. Arquitectura

```
Navegador (AnalisisDental → AnalisisMultimodelo)
  │  redimensiona ≤2048 px y recodifica JPEG (elimina EXIF)
  │  POST multipart {image} + cabecera x-dentaia-consentimiento
  ▼
/api/premium/multimodelo (Next.js, nodejs, maxDuration 60 s)
  1. Identidad Supabase (paciente/superusuario activo)  → 401/403
  2. Plan Premium verificado en servidor + función        → 403/503
  3. Interruptores DENTAIA_MULTIMODEL_*                    → 503
  4. Consentimiento temporal versionado                    → 403
  5. Limitador Upstash compartido con Smile (3/10 min)     → 429/503
  6. Firma real JPEG/PNG/WebP, ≤8 MB, 256–4096 px           → 413/415/422
  7. GET /v1/models (caché 5 min) → política de ejecución:
       · capabilities.module_selection → se piden solo quality/toothseg/detect/fdi
       · LesionSeg deshabilitado       → solicitud sin selección
       · LesionSeg activo sin selección → no se envía la foto (503 SERVICE_NOT_APPROVED)
  8. POST /v1/analyze (Bearer, 45 s, sin datos personales)
  9. Verificación: LesionSeg no aparece en executed_modules, processing_time_ms ni hallazgos
 10. Validación estricta + proyección dentaia.multimodel-analysis.v1 con estado por modelo
  ▼
Respuesta no-store: calidad, dientes, hallazgos, FDI candidatos, limitaciones, versiones
```

Reglas de la proyección (`src/features/multimodelo/contrato.ts`):

- Cada modelo tiene su estado: `ok`, `fallo`, `no_solicitado`, `no_disponible`, `omitido_por_calidad` o `requiere_segmentacion`.
- Resultados parciales seguros:

  | Falla | Sigue funcionando | No se muestra |
  |---|---|---|
  | Reglas de calidad o error global | — | todo lo posterior (no es seguro continuar) |
  | Red neuronal de calidad (reglas aceptan) | todo, con aviso "validada solo con reglas" | — |
  | DentaToothSeg | DentaDetect | dientes y FDI |
  | DentaDetect | dientes y FDI | zonas localizadas |
  | DentaFDI | dientes y zonas | números de pieza |
  | Asociación espacial | dientes y zonas | relación diente-zona |

- Calidad rechazada: no se muestran dientes ni hallazgos aunque el servicio los haya calculado.
- `lesion_findings` y las asociaciones de LesionSeg nunca se proyectan. Si aparecen, la respuesta completa se rechaza antes de llegar aquí.
- FDI: solo piezas permanentes 11–48; con más de un candidato no se elige ninguno; todo queda "por confirmar".
- Máscaras: solo PNG base64 ≤96 KB; cajas fuera de la imagen se descartan; categorías desconocidas marcan el resultado como parcial.
- Hallazgos de categorías ya mostradas por Smile V17 (decoloración, ausencia dental) se agrupan como coincidencias.
- La foto no se guarda. El historial DI-214 y el odontograma DI-213 pueden consumir el resultado mediante `aResultadoPremium` (validado con `assertPremiumVisionResult` y `observacionesPremium`), pero la ingesta HMAC sigue denegada hasta aprobar `premium_visual_evaluation`. Sin tablas ni migraciones nuevas.

## 4. Archivos

- `docs/propuestas/kids-ml-seleccion-modulos/`: propuesta para el backend ML, con implementación de referencia y 9 pruebas.

- `src/features/multimodelo/contrato.ts`: contrato remoto, proyección y adaptador Premium.
- `src/features/multimodelo/configuracion.ts`: interruptores.
- `src/features/multimodelo/imagen.ts`: inspección de firma y dimensiones.
- `src/features/multimodelo/proveedor.ts`: cliente HTTP.
- `src/features/multimodelo/manejador.ts`: controles de la ruta (dependencias inyectables).
- `src/features/multimodelo/servidor.ts`: cableado `server-only`.
- `src/features/multimodelo/constantes.ts`: consentimiento y cabecera.
- `src/features/multimodelo/presentacion.ts`: textos y fusión con Smile.
- `src/features/multimodelo/AnalisisMultimodelo.tsx` y `multimodelo.module.css`: interfaz.
- `src/app/api/premium/multimodelo/route.ts`: ruta.
- `src/features/planes/catalogo.ts`: función `premium_multimodel_analysis`.
- `src/features/analisis/AnalisisDental.tsx`: punto de montaje.
- Pruebas y fixtures: sintéticos, respuestas reales a imágenes sintéticas y una respuesta real de Railway con LesionSeg apagado.

## 5. Variables (Vercel, solo servidor)

| Variable | Preview demo | Producción |
|---|---|---|
| `DENTAIA_KIDS_ML_URL` | URL HTTPS del servicio (solo origen) | igual |
| `DENTAIA_KIDS_ML_API_KEY` | clave del servicio (Sensitive) | igual |
| `DENTAIA_MULTIMODEL_ENABLED` | `true` | `true` tras aprobación |
| `DENTAIA_MULTIMODEL_PRODUCTION_ENABLED` | — | `true` tras aprobación |
| `DENTAIA_MULTIMODEL_QUALITY` / `_TOOTHSEG` / `_DETECT` / `_FDI` | `true` | según aprobación |
| `DENTAIA_MULTIMODEL_DEPTH` | sin efecto (forzado a apagado) | — |

Nunca con prefijo `NEXT_PUBLIC_`.

## 6. Validación en Preview

1. Configurar las variables anteriores en el entorno Preview de la rama.
2. Iniciar sesión con una cuenta paciente con suscripción Premium activa (Stripe sandbox).
3. `/analisis` → subir foto (sintética o autorizada) → aceptar consentimiento Smile → Analizar.
4. Debajo del resultado Smile aparece "Análisis por modelos especializados"; aceptar su consentimiento y analizar.
5. Comprobar: control de calidad, recuadros por diente y por zona, FDI candidatos y ambiguos, limitaciones, versiones y "Pendiente de revisión profesional".
6. Negativos: cuenta Basic (la tarjeta no aparece; la API responde 403), foto oscura (calidad rechazada sin recuadros), servicio con LesionSeg reactivado y sin selección de modelos (aparece el aviso "todavía no permite excluir DentaLesionSeg").
7. Arranque en frío: el servicio puede tardar hasta 180 s; la ruta corta a 45 s con un mensaje para reintentar.

## 7. Validación con inferencia real (2026-12-01)

Estado del servicio Railway tras desactivar LesionSeg:

- `/health/live` responde 200.
- `/health/ready` responde 200 con `models_loaded: true`, tras unos 90 s de arranque en frío.
- `/v1/models` informa `dentalesionseg enabled: false` y `capabilities: null`, así que la política aplicada es `sin_lesionseg`.

Se usaron tres fotos con licencia documentada en [FOTOGRAFIAS_DEMO.md](../FOTOGRAFIAS_DEMO.md) y SHA-256 verificado:

| Foto | Licencia | Calidad | Quality | ToothSeg | Detect | FDI | Resultado |
|---|---|---|---|---|---|---|---|
| `cuidado-encias.jpg` | dominio público | aceptada (100 %) | ok | ok: 7 dientes con máscara | ok: 8 zonas (6 de cálculo, 2 de caries) | ok: 7 candidatos sin confirmar | completo; cada zona queda relacionada con su diente |
| `cuidado-habitual.jpg` | CC0 | aceptada (99,98 %) | ok | ok: 7 dientes | ok: 1 zona (caries) | ok: 7 candidatos sin confirmar | completo |
| `atencion-preventiva.jpg` | CC BY-SA 4.0 | rechazada (foto desenfocada) | ok | omitido | omitido | omitido | calidad rechazada; no se dibujan recuadros |

En las tres respuestas, `processing_time_ms` incluye `dentaquality_rules`, `dentaquality_nn`, `dentatoothseg`, `dentadetect`, `spatial_association` y `dentafdi`. **No aparecen `dentalesionseg` ni `dentadepth` en ninguna.** Además, `errors.dentalesionseg` informa "disabled in deployment profile (unverified license)". Con el servicio ya arrancado, cada análisis tarda entre 2,1 y 3,2 s.

También se comprobó el flujo completo (navegador → manejador real → Railway → interfaz) en escritorio (1440 px) y en móvil (390 px). No hay desbordamiento horizontal y la cabecera de consentimiento se envía. Solo se sustituyeron la sesión Supabase, el plan y el limitador, que tienen sus propias pruebas.

El contrato real obligó a tres ajustes:

1. **`lesion_findings` no es exclusivo de LesionSeg.** Con LesionSeg apagado, el servicio copia ahí cada detección de RF-DETR (`source: "rfdetr"`, `finding_id: "det_<instance_id>"`).
   - La verificación acepta solo copias exactas de una detección: misma clase, caja y puntuación, `area_px: null` y sin campos adicionales.
   - Cualquier otra entrada, de LesionSeg o de origen desconocido, invalida la respuesta completa.
   - Las asociaciones solo se aceptan con origen `rfdetr` o `dentadetect`.
2. **Relaciones diente-hallazgo.** Las asociaciones reales llegan con `source: "rfdetr"`. Antes se descartaban y las zonas se mostraban sin diente.
3. **Numeración temporal.** El motor FDI clasifica estas fotos de adultos como dentición mixta y propone piezas temporales (51, 53, 61…) con la permanente como alternativa. DentaIA no confirma ninguna pieza: marca el diente como ambiguo, muestra "Sin confirmar: posible 11" y añade una limitación visible.

`fixtures/real-railway-sin-lesionseg.json` contiene la respuesta real de `cuidado-encias.jpg` como prueba de regresión. No incluye datos personales (`image_id: null`).

**Historial Premium y odontograma.** El resultado real se convierte con `aResultadoPremium` y cumple `assertPremiumVisionResult` (`dentaia.premium-vision-result.v1`). A partir de él, `observacionesPremium` genera 8 observaciones del odontograma. La **escritura en el historial sigue denegada**, igual que en `main`, hasta que se apruebe la ingesta HMAC de DI-211 (`premium_visual_evaluation.implemented = false`). No se modificaron políticas RLS, migraciones ni el portal odontológico.

## 8. Licencias y seguridad para el alcance académico

| Componente | Licencia | Uso académico | Uso comercial |
|---|---|---|---|
| DentaQuality y DentaToothSeg (pesos y dataset IOP-Compass) | CC BY-NC-SA 4.0 | permitido con atribución | **no**, salvo licencia aparte |
| DentaDetect (RF-DETR Small) | Apache 2.0 | permitido | permitido (falta revisar el dataset) |
| DentaFDI y DentaGrowth (reglas propias) | propia | permitido | permitido |
| DentaDepth (Depth Anything V2 Small) | Apache 2.0 | no se usa | — |
| DentaLesionSeg | **sin verificar** | **no se ejecuta** | — |
| Fotos de validación | CC0, dominio público y CC BY-SA 4.0 | permitido con atribución | — |

Conclusión: **la integración es apta para la demostración académica**, siempre con atribución y con el aviso de que no es un diagnóstico. Antes de cualquier uso comercial hacen falta licencias para DentaToothSeg y DentaQuality.

Seguridad del servicio remoto, verificada el 2026-12-01:

- Solo acepta HTTPS; las peticiones HTTP se redirigen con 301.
- `/v1/models` y `/v1/analyze` responden 401 sin clave o con una clave errónea.
- No tiene CORS abierto.

Controles del lado de DentaIA:

- La clave solo existe en el servidor, nunca con prefijo `NEXT_PUBLIC_`.
- La URL se valida como origen HTTPS y las peticiones usan `redirect: "error"`.
- Cada petición tiene un límite de 45 s y de 6 MB de respuesta.
- La respuesta se valida de forma estricta y nunca llega cruda al navegador.
- Antes de enviar la foto se exigen el consentimiento propio, el plan Premium y el limitador compartido.
- La foto se envía sin EXIF ni datos personales.

Recomendaciones para el equipo ML, que no bloquean la demo:

- Ocultar `/docs` y `/openapi.json` en producción.
- Añadir HSTS.
- Comparar el SHA-256 completo de DentaDetect con el de DI-211.

## 9. Limitaciones

- Sin validación clínica ni pediátrica; modelos entrenados con adultos.
- Hash completo de DentaDetect y la imagen Docker remota no verificados.
- LesionSeg queda excluido porque está apagado en el servidor. Si alguien lo reactiva sin que exista selección de modelos, DentaIA deja de enviar fotos automáticamente (política `bloqueado`).
- El motor FDI propone numeración temporal en fotos de adultos; DentaIA no confirma ningún número de pieza.
- Licencias no comerciales en ToothSeg y Quality.
- El arranque en frío de Railway supera el límite de una función de Vercel.
- La persistencia opcional de DentaDetect usa el contrato Premium Vision de DI-214 con consentimiento para guardar resultados. El expediente profesional puede revisar observaciones de evaluaciones explícitamente compartidas con una autorización clínica vigente. El resto de la respuesta multimodelo sigue disponible para la evaluación en curso.

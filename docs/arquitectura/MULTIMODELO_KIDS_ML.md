# Integración multimodelo DentaIA Kids ML

Estado: **integrado detrás de interruptores apagados por defecto**. Sin despliegue en producción.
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
| dentalesionseg | **Bloqueado** | **sí (activo)** | lesion-v1-imagenet · epoch-0050.pt | c14f5a14 | sin verificar |

Dataset de entrenamiento declarado: IOP-Compass (dentición adulta). Sin validación clínica ni pediátrica.

### Hallazgos de auditoría

1. **LesionSeg está habilitado y se ejecuta en el servicio remoto** (≈530 ms por petición), en contra del handoff (`DENTAIA_ENABLE_LESIONSEG=0`). **La API no permite elegir modelos por solicitud**: las claves desconocidas de `request_data` se ignoran en silencio (verificado con `modules`, `enabled_modules`, `disable_modules`, `include_lesionseg` y un `analysis_mode` inválido). Por eso DentaIA no envía fotos a ese servicio hasta que exista una de las dos salidas descritas en [la propuesta de selección de modelos](../propuestas/kids-ml-seleccion-modulos/README.md): el campo `modules` o un despliegue con LesionSeg apagado.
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
- Pruebas y fixtures (sintéticos y respuestas reales a imágenes sintéticas).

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
6. Negativos: cuenta Basic (la tarjeta no aparece; la API responde 403), foto oscura (calidad rechazada sin recuadros), servicio actual de Railway sin selección de modelos (aviso "todavía no permite excluir DentaLesionSeg").
7. Arranque en frío: el servicio puede tardar hasta 180 s; la ruta corta a 45 s con un mensaje para reintentar.

## 7. Limitaciones

- Sin validación clínica ni pediátrica; modelos entrenados con adultos.
- Hash completo de DentaDetect y la imagen Docker remota no verificados.
- LesionSeg activo en remoto y sin selección de modelos: DentaIA no puede usar el servicio actual hasta aplicar la opción A o B de la propuesta.
- Licencias no comerciales en ToothSeg y Quality.
- El arranque en frío de Railway supera el límite de una función de Vercel.
- Persistencia en historial pendiente de la aprobación de DI-211 (ingesta HMAC).

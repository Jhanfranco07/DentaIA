# Propuesta: selección de modelos por solicitud en DentaIA Kids ML

**Para:** equipo de DentaIA Kids ML.
**Objetivo:** que DentaIA Base pueda usar DentaQuality, DentaToothSeg, DentaDetect y DentaFDI **sin que DentaLesionSeg se ejecute** con sus fotos, mientras su licencia esté pendiente. DentaIA Kids no cambia de comportamiento.

## Por qué hace falta

Contrato actual: OpenAPI 1.0.0, verificado contra el servicio desplegado el 2026-12-01.

- `POST /v1/analyze` solo acepta `image` y `request_data`. `AnalyzeRequest` no tiene ningún campo para elegir modelos.
- Las claves desconocidas en `request_data` se ignoran en silencio. Probamos `modules`, `enabled_modules`, `disable_modules`, `include_lesionseg` y un `analysis_mode` inválido: en todos los casos `processing_time_ms` incluyó `dentalesionseg`.
- `GET /v1/models` informa `dentalesionseg: enabled: true`.

Con esa API, la única forma de que LesionSeg no procese una foto de DentaIA es no enviarla. **Actualización del 2026-12-01:** el despliegue actual aplicó la opción B (`DENTAIA_ENABLE_LESIONSEG=false`), así que DentaIA ya puede usarlo. La opción A sigue siendo la recomendada, porque permite que Kids y DentaIA compartan servicio sin depender de un interruptor global.

## Opción A (recomendada): campo opcional `modules`

Cambio mínimo, en cuatro puntos. Todo es retrocompatible: si `modules` no se envía, el servicio hace exactamente lo de hoy.

### 1. `AnalyzeRequest`

```python
class AnalyzeRequest(BaseModel):
    # ... campos actuales sin cambios ...
    modules: list[Literal["dentaquality", "dentatoothseg", "dentadetect", "dentalesionseg",
                          "dentafdi", "dentadepth", "dentagrowth"]] | None = None
```

Con `modules` presente se aplican estas reglas:

- No se admiten duplicados.
- `dentaquality` es obligatorio, porque es el filtro de seguridad.
- Un nombre desconocido devuelve **422**. No se ignora en silencio.

### 2. Pipeline

Al inicio de `/v1/analyze` se calcula el plan con `resolve_modules()` ([seleccion_modulos.py](seleccion_modulos.py)). Después, cada paso se envuelve:

```python
plan = resolve_modules(req.modules, server_enabled=SETTINGS.enabled_modules, include_depth=req.include_depth)
if plan.runs("dentalesionseg"):
    lesions = run_lesionseg(image)      # sin cambios cuando Kids no envía `modules`
if plan.spatial_association:
    associations = associate(teeth, detections, lesions)
```

Un módulo que no está en `plan.run` no se carga ni se invoca. Tampoco aparece en `processing_time_ms`.

### 3. `AnalyzeResponse`, con campos nuevos opcionales

```python
executed_modules: list[str] | None = None        # plan.executed_modules(quality_nn_enabled=...)
skipped_modules: dict[str, str] | None = None    # {"dentalesionseg": "not_requested", ...}
```

Los motivos posibles son `not_requested`, `disabled_on_server` y `missing_dependency`.

### 4. `GET /v1/models`

```json
{ "schema_version": "1.0", "deployment_profile": "deployment", "capabilities": { "module_selection": true }, "models": [ ... ] }
```

### Garantías para DentaIA Kids

- Sin `modules`, el plan es idéntico al actual. La prueba `test_sin_modules_se_ejecuta_lo_mismo_que_hoy` lo verifica.
- No cambia ningún campo existente ni su significado. Los campos nuevos son opcionales.
- Los interruptores `DENTAIA_ENABLE_*` del servidor siguen mandando: nunca se ejecuta algo deshabilitado, aunque se pida.

### Pruebas de la referencia

```
python -m unittest discover -s docs/propuestas/kids-ml-seleccion-modulos
```

Las 9 pruebas pasan. Al integrarlo, conviene añadir dos pruebas de API:

- Con `modules` sin LesionSeg, `processing_time_ms` y `executed_modules` no contienen `dentalesionseg`.
- Sin `modules`, la respuesta es igual a la actual.

## Opción B (sin código): segundo despliegue para DentaIA Base

El backend ya tiene `DENTAIA_ENABLE_LESIONSEG`. Basta con desplegar la misma imagen como un servicio aparte en Railway, con `DENTAIA_ENABLE_LESIONSEG=0` y su propia clave, y apuntar `DENTAIA_KIDS_ML_URL` de DentaIA a ese servicio. Kids sigue en su despliegue actual.

DentaIA lo detecta automáticamente: `/v1/models` informa `dentalesionseg: enabled: false`, y la respuesta no lo incluye en `processing_time_ms`. El coste es duplicar la memoria del servicio.

## Qué hace DentaIA con cada opción

Está implementado en `src/features/multimodelo/contrato.ts` (`politicaEjecucion`, `respuestaSinLesionSeg`).

| Servidor | Decisión de DentaIA | Verificación posterior |
|---|---|---|
| `capabilities.module_selection: true` | Envía `modules: [dentaquality, dentatoothseg, dentadetect, dentafdi]` | Exige `executed_modules` sin módulos no pedidos, sin `dentalesionseg` en `processing_time_ms` y sin lesiones |
| LesionSeg deshabilitado | Envía la solicitud sin selección | Comprueba que LesionSeg no aparece habilitado ni en tiempos ni en hallazgos |
| LesionSeg habilitado y sin selección | **No envía la foto** | — |

Si una respuesta incumple, DentaIA descarta todo el resultado y bloquea. No basta con ocultar la salida de LesionSeg.

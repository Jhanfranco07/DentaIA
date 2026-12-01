"""Selección de modelos por solicitud para DentaIA Kids ML (propuesta mínima y retrocompatible).

Implementación de referencia, sin dependencias, para integrar en el backend de DentaIA Kids ML.
- Sin `modules` en la solicitud: se ejecuta exactamente lo mismo que hoy (todo lo habilitado en el servidor).
- Con `modules`: solo se ejecuta la intersección entre lo pedido y lo habilitado, respetando dependencias.
- La respuesta declara `executed_modules` y `skipped_modules` para que el cliente pueda verificarlo.
"""
from __future__ import annotations

from dataclasses import dataclass, field

SELECTABLE = (
    "dentaquality",
    "dentatoothseg",
    "dentadetect",
    "dentalesionseg",
    "dentafdi",
    "dentadepth",
    "dentagrowth",
)
# Pasos internos que se informan en executed_modules (coinciden con processing_time_ms actual).
QUALITY_STEPS = ("dentaquality_rules", "dentaquality_nn")
DEPENDENCIES = {"dentafdi": ("dentatoothseg",)}


class ModuleSelectionError(ValueError):
    """Selección inválida: el endpoint debe responder 422."""


@dataclass(frozen=True)
class ExecutionPlan:
    run: frozenset[str]
    skipped: dict[str, str] = field(default_factory=dict)
    spatial_association: bool = False

    def runs(self, module: str) -> bool:
        return module in self.run

    def executed_modules(self, quality_nn_enabled: bool) -> list[str]:
        executed: list[str] = []
        if "dentaquality" in self.run:
            executed.append("dentaquality_rules")
            if quality_nn_enabled:
                executed.append("dentaquality_nn")
        executed += [m for m in SELECTABLE if m != "dentaquality" and m in self.run]
        if self.spatial_association:
            executed.append("spatial_association")
        return executed


def resolve_modules(
    requested: list[str] | None,
    server_enabled: dict[str, bool],
    include_depth: bool,
) -> ExecutionPlan:
    """Calcula qué módulos se ejecutan en una solicitud.

    `server_enabled` refleja los interruptores actuales del servidor (DENTAIA_ENABLE_*).
    """
    enabled = {m for m in SELECTABLE if server_enabled.get(m, False)}
    enabled.add("dentaquality")  # El filtro de calidad es obligatorio en el pipeline actual.

    if requested is None:
        # Comportamiento actual, sin cambios para DentaIA Kids.
        run = set(enabled)
        if not include_depth:
            run.discard("dentadepth")
        return _plan(run, {})

    if not isinstance(requested, list) or not all(isinstance(m, str) for m in requested):
        raise ModuleSelectionError("modules must be a list of strings")
    if len(set(requested)) != len(requested):
        raise ModuleSelectionError("modules must not contain duplicates")
    unknown = [m for m in requested if m not in SELECTABLE]
    if unknown:
        raise ModuleSelectionError(f"unknown modules: {', '.join(sorted(unknown))}")
    if "dentaquality" not in requested:
        raise ModuleSelectionError("dentaquality is mandatory when selecting modules")

    wanted = set(requested)
    skipped: dict[str, str] = {}
    run: set[str] = set()
    for module in SELECTABLE:
        if module not in wanted:
            skipped[module] = "not_requested"
        elif module not in enabled:
            skipped[module] = "disabled_on_server"
        else:
            run.add(module)
    for module, needs in DEPENDENCIES.items():
        if module in run and not all(n in run for n in needs):
            run.discard(module)
            skipped[module] = "missing_dependency"
    return _plan(run, skipped)


def _plan(run: set[str], skipped: dict[str, str]) -> ExecutionPlan:
    spatial = "dentatoothseg" in run and ("dentadetect" in run or "dentalesionseg" in run)
    return ExecutionPlan(run=frozenset(run), skipped=skipped, spatial_association=spatial)

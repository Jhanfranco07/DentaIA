"""Pruebas de la selección de modelos. Ejecutar: python -m unittest discover -s docs/propuestas/kids-ml-seleccion-modulos"""
import unittest

from seleccion_modulos import ModuleSelectionError, resolve_modules

# Perfil actual de Railway según GET /v1/models (2026-12-01).
RAILWAY = {
    "dentaquality": True,
    "dentatoothseg": True,
    "dentadetect": True,
    "dentalesionseg": True,
    "dentafdi": True,
    "dentadepth": True,
    "dentagrowth": True,
}
DENTAIA_BASE = ["dentaquality", "dentatoothseg", "dentadetect", "dentafdi"]


class CompatibilidadKids(unittest.TestCase):
    def test_sin_modules_se_ejecuta_lo_mismo_que_hoy(self):
        plan = resolve_modules(None, RAILWAY, include_depth=False)
        self.assertEqual(plan.run, frozenset(RAILWAY) - {"dentadepth"})
        self.assertTrue(plan.runs("dentalesionseg"))
        self.assertTrue(plan.spatial_association)
        self.assertEqual(plan.skipped, {})

    def test_sin_modules_respeta_include_depth(self):
        self.assertTrue(resolve_modules(None, RAILWAY, include_depth=True).runs("dentadepth"))

    def test_sin_modules_respeta_interruptores_del_servidor(self):
        perfil = {**RAILWAY, "dentalesionseg": False}
        self.assertFalse(resolve_modules(None, perfil, include_depth=False).runs("dentalesionseg"))


class SeleccionDentaIA(unittest.TestCase):
    def test_dentaia_base_no_ejecuta_lesionseg_aunque_este_habilitado(self):
        plan = resolve_modules(DENTAIA_BASE, RAILWAY, include_depth=False)
        self.assertEqual(plan.run, frozenset(DENTAIA_BASE))
        self.assertFalse(plan.runs("dentalesionseg"))
        self.assertFalse(plan.runs("dentadepth"))
        self.assertFalse(plan.runs("dentagrowth"))
        self.assertEqual(plan.skipped["dentalesionseg"], "not_requested")
        self.assertTrue(plan.spatial_association)
        self.assertEqual(
            plan.executed_modules(quality_nn_enabled=True),
            ["dentaquality_rules", "dentaquality_nn", "dentatoothseg", "dentadetect", "dentafdi", "spatial_association"],
        )

    def test_modulo_pedido_pero_deshabilitado_en_el_servidor(self):
        plan = resolve_modules(DENTAIA_BASE, {**RAILWAY, "dentadetect": False}, include_depth=False)
        self.assertFalse(plan.runs("dentadetect"))
        self.assertEqual(plan.skipped["dentadetect"], "disabled_on_server")
        self.assertFalse(plan.spatial_association)
        self.assertTrue(plan.runs("dentafdi"))

    def test_fdi_sin_segmentacion_se_omite_por_dependencia(self):
        plan = resolve_modules(["dentaquality", "dentadetect", "dentafdi"], RAILWAY, include_depth=False)
        self.assertFalse(plan.runs("dentafdi"))
        self.assertEqual(plan.skipped["dentafdi"], "missing_dependency")
        self.assertTrue(plan.runs("dentadetect"))

    def test_calidad_es_obligatoria(self):
        with self.assertRaises(ModuleSelectionError):
            resolve_modules(["dentatoothseg"], RAILWAY, include_depth=False)

    def test_entradas_invalidas_responden_422(self):
        for invalida in (["dentaquality", "tumorseg"], ["dentaquality", "dentaquality"], "dentaquality", [1]):
            with self.assertRaises(ModuleSelectionError, msg=str(invalida)):
                resolve_modules(invalida, RAILWAY, include_depth=False)

    def test_la_red_de_calidad_puede_no_estar_disponible(self):
        plan = resolve_modules(DENTAIA_BASE, RAILWAY, include_depth=False)
        self.assertEqual(plan.executed_modules(quality_nn_enabled=False)[0], "dentaquality_rules")
        self.assertNotIn("dentaquality_nn", plan.executed_modules(quality_nn_enabled=False))


if __name__ == "__main__":
    unittest.main()

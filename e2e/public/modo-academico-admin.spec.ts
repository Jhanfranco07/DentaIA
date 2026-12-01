import { expect, test } from "playwright/test";

const id = (n: number) => `72000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("administrador habilita y desactiva un odontólogo demo para la modalidad académica (API sintética)", async ({ page, context, baseURL }, testInfo) => {
  test.setTimeout(60_000);
  const user = { id: id(1), aud: "authenticated", app_metadata: { dentaia: { version: 1, estado: "activo", roles: ["superusuario"] } }, user_metadata: {} };
  await page.addInitScript(({ user }) => {
    const expires_at = Math.floor(Date.now() / 1000) + 3600;
    const token = [btoa('{"alg":"HS256","typ":"JWT"}'), btoa(JSON.stringify({ sub: user.id, exp: expires_at })), "test"].join(".");
    localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: token, refresh_token: "synthetic", expires_at, token_type: "bearer", user }));
  }, { user });
  const demo = { userId: id(2), email: "demo-a@example.test", nombre: "Odontólogo Demo A", estadoCuenta: "activo", cuentaConfirmada: true,
    professionalId: id(3), estadoProfesional: "verified",
    perfil: { nombre: "Odontólogo Demo A", especialidad: "General", distrito: "Lima", esDemo: true, activo: false },
    credenciales: [{ decision: "approved", referencia: "FASE8-DEMO-SIN-VALIDEZ-CLINICA", motivo: "Cuenta sintética", fecha: "2026-11-03T12:00:00Z", revisor: "admin@example.test" }],
    membresias: [{ membershipId: id(5), clinica: "Clínica Demo A - FICTICIA", estado: "active", desde: "2026-11-03T12:00:00Z", hasta: null, vigente: true }] };
  const academico = { professionalId: id(3), dentistId: id(4), nombre: "Odontólogo Demo A", activo: false, cuentaAcademica: true, elegible: true, habilitado: false };
  const operations: string[] = [], keys: string[] = [], realWrites: string[] = [];
  let denied = false;
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === "http://127.0.0.1:1" && url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname === "/api/administracion/acceso") return route.fulfill({ json: { autorizado: true } });
    if (url.pathname === "/api/administracion/profesionales") {
      if (request.method() === "POST") { realWrites.push(request.postDataJSON().operacion); return route.fulfill({ status: 409, json: { ok: false, codigo: "PERFIL_DEMO_NO_MODIFICABLE" } }); }
      return route.fulfill({ json: { ok: true, status: 200, profesionales: [demo], perfilesDemo: 6, clinicas: [{ id: id(6), nombre: "Clínica Demo A - FICTICIA" }], auditoria: [] } });
    }
    if (url.pathname === "/api/administracion/profesionales/demo-academico") {
      if (request.method() === "POST") {
        const body = request.postDataJSON(); operations.push(body.operacion); keys.push(request.headers()["idempotency-key"]);
        expect(request.headers().authorization).toMatch(/^Bearer /);
        expect(body).toEqual({ operacion: body.operacion, professionalId: id(3) });
        if (denied) return route.fulfill({ status: 409, json: { ok: false, codigo: "DEMO_NO_ELEGIBLE" } });
        const activo = body.operacion === "habilitar";
        academico.activo = academico.habilitado = activo; demo.perfil.activo = activo;
        return route.fulfill({ json: { ok: true, status: 200, codigo: activo ? "PERFIL_DEMO_HABILITADO" : "PERFIL_DEMO_DESACTIVADO" } });
      }
      return route.fulfill({ json: { ok: true, status: 200, codigo: "LISTADO", perfiles: [academico],
        auditoria: operations.map((operacion, i) => ({ requestId: keys[i], operacion: `academic_demo_${operacion === "habilitar" ? "enable" : "disable"}`, actor: "admin@example.test", resultado: "OK", fecha: "2026-12-01T12:00:00Z" })) } });
    }
    if (["GET", "HEAD"].includes(request.method())) return route.continue();
    throw new Error(`Solicitud no autorizada en QA: ${url.pathname}`);
  });

  await page.goto("/administracion");
  await page.getByRole("button", { name: "Profesionales", exact: true }).click();
  await page.getByRole("combobox", { name: "Profesional", exact: true }).selectOption(id(2));
  const seccion = page.getByRole("region", { name: "Modalidad académica" });
  await expect(seccion).toContainText("no se convierte en real");
  await expect(seccion.getByRole("status")).toHaveText("Listo para habilitar.");
  // Los controles de perfiles reales no se ofrecen para un perfil de demostración.
  await expect(page.getByRole("button", { name: "Activar perfil y vincular si corresponde" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Aprobar verificación" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Desactivar y revocar accesos" })).toBeDisabled();

  await page.getByRole("button", { name: "Habilitar para demostración académica" }).click();
  await expect(seccion.getByRole("status")).toHaveText("Habilitado en el directorio de demostración.");
  await expect(page.getByText(/Demostración · verified · Publicación habilitada/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Habilitar para demostración académica" })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("academico-habilitado.png"), fullPage: true, animations: "disabled" });

  await page.getByRole("button", { name: "Desactivar y revocar accesos" }).click();
  await expect(seccion.getByRole("status")).toHaveText("Listo para habilitar.");
  await page.getByText("Trazabilidad administrativa (últimas 100 operaciones)").click();
  await expect(page.getByText(/academic_demo_enable · admin@example.test/)).toBeVisible();
  await expect(page.getByText(/academic_demo_disable · admin@example.test/)).toBeVisible();

  denied = true;
  await page.getByRole("button", { name: "Habilitar para demostración académica" }).click();
  await expect(page.getByRole("region", { name: "Gestión profesional" }).getByRole("alert")).toContainText("Falta verificación vigente o membresía clínica activa");
  expect(operations).toEqual(["habilitar", "desactivar", "habilitar"]);
  expect(new Set(keys).size).toBe(3);
  expect(realWrites).toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("academico-mobile.png"), fullPage: true, animations: "disabled" });
});

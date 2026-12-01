import { expect, test } from "playwright/test";

const id = (n: number) => `71000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("administrador completa registro, revisión y publicación con API sintética", async ({ page, context, baseURL }, testInfo) => {
  // Incluye cuatro escrituras, recargas y vistas responsive, además de la compilación inicial.
  test.setTimeout(60_000);
  const user = { id: id(1), aud: "authenticated", app_metadata: { dentaia: { version: 1, estado: "activo", roles: ["superusuario"] } }, user_metadata: {} };
  await page.addInitScript(({ user }) => {
    const expires_at = Math.floor(Date.now() / 1000) + 3600;
    const token = [btoa('{"alg":"HS256","typ":"JWT"}'), btoa(JSON.stringify({ sub: user.id, exp: expires_at })), "test"].join(".");
    localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: token, refresh_token: "synthetic", expires_at, token_type: "bearer", user }));
  }, { user });
  const professional = { userId: id(2), email: "profesional@example.test", nombre: "Profesional sintético", estadoCuenta: "activo", cuentaConfirmada: true,
    professionalId: null as string | null, estadoProfesional: null as string | null,
    perfil: null as { nombre: string; especialidad: string; distrito: string; activo: boolean; esDemo: boolean } | null,
    credenciales: [] as object[], membresias: [] as object[] };
  const operations: string[] = [], keys: string[] = [];
  let denied = false;
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === "http://127.0.0.1:1" && url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname === "/api/administracion/acceso") return route.fulfill({ json: { autorizado: true } });
    if (url.pathname === "/api/administracion/profesionales") {
      if (request.method() === "POST") {
        const body = request.postDataJSON(); operations.push(body.operacion); keys.push(request.headers()["idempotency-key"]);
        expect(request.headers().authorization).toMatch(/^Bearer /);
        if (denied) return route.fulfill({ status: 403, json: { ok: false, codigo: "ROL_O_MFA_INSUFICIENTE" } });
        if (body.operacion === "registrar") {
          expect(body).toEqual({ operacion: "registrar", userId: id(2), nombre: "Dra. Sintética", especialidad: "General", distrito: "Lima" });
          professional.professionalId = id(3); professional.estadoProfesional = "pending";
          professional.perfil = { nombre: body.nombre, especialidad: body.especialidad, distrito: body.distrito, esDemo: false, activo: false };
        } else if (body.operacion === "verificar") {
          expect(body.decision).toBe("approved"); expect(body.referencia).toBe("Documento sintético QA");
          professional.estadoProfesional = "verified";
          professional.credenciales = [{ decision: body.decision, referencia: body.referencia, motivo: body.motivo, fecha: "2026-12-01T12:00:00Z", revisor: "admin@example.test" }];
        } else if (body.operacion === "habilitar") {
          expect(body.clinicId).toBe(id(4)); professional.perfil!.activo = true;
          professional.membresias = [{ membershipId: id(5), clinica: "Clínica sintética QA", estado: "active", desde: "2026-12-01T12:00:00Z", hasta: null, vigente: true }];
        } else if (body.operacion === "desactivar") professional.perfil!.activo = false;
        else throw new Error("Operación inesperada");
        return route.fulfill({ json: { ok: true, status: 200, codigo: "OPERACION_CONFIRMADA" } });
      }
      return route.fulfill({ json: { ok: true, status: 200, profesionales: [professional], perfilesDemo: 4,
        clinicas: [{ id: id(4), nombre: "Clínica sintética QA" }], auditoria: operations.map((operacion, i) => ({ requestId: keys[i], operacion, actor: "admin@example.test", resultado: "OK", fecha: "2026-12-01T12:00:00Z" })) } });
    }
    if (["GET", "HEAD"].includes(request.method())) return route.continue();
    throw new Error(`Solicitud no autorizada en QA: ${url.pathname}`);
  });
  await page.goto("/administracion");
  await page.getByRole("button", { name: "Profesionales", exact: true }).click();
  await page.getByRole("combobox", { name: "Profesional", exact: true }).selectOption(id(2));
  await page.getByLabel("Nombre profesional").fill("Dra. Sintética");
  await page.getByLabel("Especialidad", { exact: true }).fill("General");
  await page.getByLabel("Distrito", { exact: true }).fill("Lima");
  await page.getByRole("button", { name: "Registrar perfil pendiente" }).click();
  await expect(page.getByRole("button", { name: "Activar perfil y vincular si corresponde" })).toBeDisabled();
  await page.getByLabel("Referencia documental").fill("Documento sintético QA");
  await page.getByLabel("Motivo de la decisión").fill("Revisión simulada aislada");
  await page.getByRole("button", { name: "Aprobar verificación" }).click();
  await page.getByLabel("Clínica para la activación").selectOption(id(4));
  await page.getByRole("button", { name: "Activar perfil y vincular si corresponde" }).click();
  await expect(page.getByText(/Publicación habilitada/)).toBeVisible();
  await expect(page.getByText(/Clínica sintética QA · Vigente/)).toBeVisible();
  await page.getByRole("button", { name: "Desactivar perfil público" }).click();
  await expect(page.getByText(/Perfil real · verified · No publicado/)).toBeVisible();
  await page.getByText("Trazabilidad administrativa (últimas 100 operaciones)").click();
  await expect(page.getByText(/registrar · admin@example.test/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("profesionales-desktop.png"), fullPage: true, animations: "disabled" });
  denied = true;
  await page.getByRole("button", { name: "Activar perfil y vincular si corresponde" }).click();
  await expect(page.getByRole("region", { name: "Gestión profesional" }).getByRole("alert")).toContainText("Operación rechazada");
  expect(operations).toEqual(["registrar", "verificar", "habilitar", "desactivar", "habilitar"]);
  expect(new Set(keys).size).toBe(5);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.evaluate(() => document.documentElement.setAttribute("data-tema", "oscuro"));
  await expect(page.getByRole("heading", { name: "Gestión profesional" })).toBeVisible();
  await expect(page.getByLabel("Buscar nombre o correo")).toHaveCSS("background-color", "rgb(18, 38, 69)"); // --marca-dark-surface (#132)
  await page.screenshot({ path: testInfo.outputPath("profesionales-mobile-dark.png"), fullPage: true, animations: "disabled" });
});

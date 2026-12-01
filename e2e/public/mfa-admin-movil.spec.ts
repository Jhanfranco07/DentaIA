import { expect, test } from "playwright/test";

const id = (n: number) => `73000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Regresión de Production (móvil): al volver del autenticador el desafío se desmontaba, y al pegar «123 456»
// el maxLength truncaba a cinco dígitos y el botón quedaba deshabilitado sin aviso.
test("desafío MFA administrativo: conserva el código al volver a la pestaña y acepta el código pegado con espacio", async ({ page, context, baseURL }) => {
  test.setTimeout(60_000);
  const factorId = id(9);
  const user = { id: id(1), aud: "authenticated", confirmed_at: "2026-11-01T00:00:00Z", is_anonymous: false,
    app_metadata: { dentaia: { version: 1, estado: "activo", roles: ["superusuario"] } }, user_metadata: {},
    factors: [{ id: factorId, factor_type: "totp", status: "verified", friendly_name: "Autenticador" }] };
  await page.addInitScript(({ user }) => {
    const expires_at = Math.floor(Date.now() / 1000) + 3600;
    const token = [btoa('{"alg":"HS256","typ":"JWT"}'), btoa(JSON.stringify({ sub: user.id, exp: expires_at, aal: "aal1" })), "test"].join(".");
    localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: token, refresh_token: "synthetic", expires_at, token_type: "bearer", user }));
  }, { user });
  let comprobaciones = 0;
  const desafios: string[] = [];
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === "http://127.0.0.1:1") {
      if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
      if (url.pathname === `/auth/v1/factors/${factorId}/challenge`) {
        desafios.push(request.method());
        return route.fulfill({ status: 400, json: { code: "mfa_verification_failed", message: "sintético" } });
      }
      return route.abort();
    }
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname === "/api/administracion/acceso") {
      comprobaciones++;
      return route.fulfill({ status: 403, json: { ok: false, codigo: "MFA_AAL2_PENDIENTE" } });
    }
    if (["GET", "HEAD"].includes(request.method())) return route.continue();
    throw new Error(`Solicitud no autorizada en QA: ${url.pathname}`);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/administracion");
  const campo = page.getByLabel("Código actual de seis dígitos");
  await expect(campo).toBeVisible();
  const boton = page.getByRole("button", { name: "Verificar y volver a comprobar acceso" });
  const previas = comprobaciones;

  await campo.focus();
  await page.keyboard.insertText("123");
  // Simula volver desde la app autenticadora: Supabase recupera la sesión y emite eventos de la misma identidad.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(500);
  await expect(campo).toHaveValue("123");
  expect(comprobaciones).toBe(previas);

  await page.keyboard.insertText(" 456");
  await expect(campo).toHaveValue("123456");
  await expect(page.getByText("Código completo.")).toBeVisible();
  await expect(boton).toBeEnabled();
  await boton.click();
  await expect(page.getByRole("alert").filter({ hasText: /rechazó el código|no fue aceptado/ })).toBeVisible();
  expect(desafios).toEqual(["POST"]);
});

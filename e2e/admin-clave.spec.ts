import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_PASSWORD, E2E_ADMIN_USER } from "./helpers/api";

const CLAVE_NUEVA_E2E = "AdminSeguro#2026";

async function loginAdminConClave(page: Page, clave: string): Promise<void> {
  await page.goto("/admin");
  await page.getByLabel("Usuario").fill(E2E_ADMIN_USER);
  await page.getByLabel("Contraseña", { exact: true }).fill(clave);
  await page.getByRole("button", { name: "Ingresar" }).click();
}

test.describe("Cambio de contraseña de administración", () => {
  test("valida formulario, cambia contraseña en escritorio y móvil, cierra otras sesiones y permite reingresar", async ({
    browser,
    baseURL,
  }) => {
    const contextoEscritorio = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
    });
    const contextoOtroDispositivo = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
    });
    const contextoMovil = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
    });

    let claveActiva = E2E_ADMIN_PASSWORD;

    try {
      const page = await contextoEscritorio.newPage();
      const otroDispositivo = await contextoOtroDispositivo.newPage();

      // 1. Iniciar sesión en dos dispositivos de escritorio como admin.
      await loginAdminConClave(page, E2E_ADMIN_PASSWORD);
      await expect(page.getByRole("heading", { name: "Salón" })).toBeVisible();

      await loginAdminConClave(otroDispositivo, E2E_ADMIN_PASSWORD);
      await expect(
        otroDispositivo.getByRole("heading", { name: "Salón" }),
      ).toBeVisible();

      // 2. Abrir Configuración en escritorio.
      await page.getByRole("button", { name: "Configuración" }).click();
      await expect(
        page.getByRole("heading", { name: "Contraseña de administración" }),
      ).toBeVisible();

      // 3. Validaciones en UI: nueva contraseña corta y confirmación distinta.
      await page
        .getByLabel("Contraseña actual", { exact: true })
        .fill(E2E_ADMIN_PASSWORD);
      await page.getByLabel("Nueva contraseña", { exact: true }).fill("corta");
      await page
        .getByLabel("Confirmar nueva contraseña", { exact: true })
        .fill("corta");
      await page.getByRole("button", { name: "Cambiar contraseña" }).click();
      await expect(page.getByRole("alert")).toContainText(
        "entre 8 y 128 caracteres",
      );

      await page
        .getByLabel("Nueva contraseña", { exact: true })
        .fill(CLAVE_NUEVA_E2E);
      await page
        .getByLabel("Confirmar nueva contraseña", { exact: true })
        .fill("OtraClave999");
      await page.getByRole("button", { name: "Cambiar contraseña" }).click();
      await expect(page.getByRole("alert")).toContainText(
        "La confirmación no coincide",
      );

      // 4. Error de API: contraseña actual incorrecta.
      await page
        .getByLabel("Contraseña actual", { exact: true })
        .fill("claveIncorrecta");
      await page
        .getByLabel("Nueva contraseña", { exact: true })
        .fill(CLAVE_NUEVA_E2E);
      await page
        .getByLabel("Confirmar nueva contraseña", { exact: true })
        .fill(CLAVE_NUEVA_E2E);
      await page.getByRole("button", { name: "Cambiar contraseña" }).click();
      await expect(page.getByRole("alert")).toContainText(
        "La contraseña actual es incorrecta",
      );

      // 5. Cambio exitoso en escritorio -> vuelve al login y cierra el otro dispositivo.
      await page
        .getByLabel("Contraseña actual", { exact: true })
        .fill(E2E_ADMIN_PASSWORD);
      await page.getByRole("button", { name: "Cambiar contraseña" }).click();
      claveActiva = CLAVE_NUEVA_E2E;

      await expect(
        page.getByRole("button", { name: "Ingresar" }),
      ).toBeVisible();
      await expect(
        otroDispositivo.getByRole("button", { name: "Ingresar" }),
      ).toBeVisible();

      // 6. Contraseña anterior falla y la nueva ingresa correctamente.
      await page.getByLabel("Usuario").fill(E2E_ADMIN_USER);
      await page
        .getByLabel("Contraseña", { exact: true })
        .fill(E2E_ADMIN_PASSWORD);
      await page.getByRole("button", { name: "Ingresar" }).click();
      await expect(page.getByRole("alert")).toContainText(
        "Usuario o contraseña incorrectos",
      );

      await page
        .getByLabel("Contraseña", { exact: true })
        .fill(CLAVE_NUEVA_E2E);
      await page.getByRole("button", { name: "Ingresar" }).click();
      await expect(page.getByRole("heading", { name: "Salón" })).toBeVisible();

      // 7. Flujo móvil: entrar con la nueva contraseña, abrir Más -> Configuración y restaurar la original.
      const movilPage = await contextoMovil.newPage();
      await loginAdminConClave(movilPage, CLAVE_NUEVA_E2E);
      await expect(
        movilPage.getByRole("heading", { name: /Salón/i }),
      ).toBeVisible();

      await movilPage.getByRole("button", { name: "Más" }).click();
      await movilPage.getByRole("button", { name: "Configuración" }).click();
      await expect(
        movilPage.getByRole("heading", {
          name: "Contraseña de administración",
        }),
      ).toBeVisible();

      await movilPage
        .getByLabel("Contraseña actual", { exact: true })
        .fill(CLAVE_NUEVA_E2E);
      await movilPage
        .getByLabel("Nueva contraseña", { exact: true })
        .fill(E2E_ADMIN_PASSWORD);
      await movilPage
        .getByLabel("Confirmar nueva contraseña", { exact: true })
        .fill(E2E_ADMIN_PASSWORD);
      await movilPage
        .getByRole("button", { name: "Cambiar contraseña" })
        .click();
      claveActiva = E2E_ADMIN_PASSWORD;

      await expect(
        movilPage.getByRole("button", { name: "Ingresar" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Ingresar" }),
      ).toBeVisible();

      await movilPage.getByLabel("Usuario").fill(E2E_ADMIN_USER);
      await movilPage
        .getByLabel("Contraseña", { exact: true })
        .fill(E2E_ADMIN_PASSWORD);
      await movilPage.getByRole("button", { name: "Ingresar" }).click();
      await expect(
        movilPage.getByRole("heading", { name: /Salón/i }),
      ).toBeVisible();
    } finally {
      if (claveActiva !== E2E_ADMIN_PASSWORD) {
        const apiCtx = await browser.newContext({ baseURL });
        try {
          const loginRes = await apiCtx.request.post("/api/auth/admin", {
            data: { usuario: E2E_ADMIN_USER, clave: claveActiva },
          });
          if (loginRes.ok()) {
            await apiCtx.request.patch("/api/admin/clave", {
              data: {
                claveActual: claveActiva,
                claveNueva: E2E_ADMIN_PASSWORD,
              },
            });
          }
        } finally {
          await apiCtx.close();
        }
      }
      await contextoEscritorio.close();
      await contextoOtroDispositivo.close();
      await contextoMovil.close();
    }
  });
});

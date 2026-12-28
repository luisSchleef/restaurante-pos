import { expect, type Page } from "@playwright/test";
import {
  E2E_ADMIN_PASSWORD,
  E2E_ADMIN_USER,
  E2E_MESERO_PIN,
} from "./api";

export async function ingresarComoAdmin(page: Page): Promise<void> {
  await page.goto("/admin");
  await page.getByLabel("Usuario").fill(E2E_ADMIN_USER);
  await page.getByLabel("Contraseña", { exact: true }).fill(E2E_ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page.getByRole("heading", { name: "Salón" })).toBeVisible();
}

export async function ingresarComoMesero(
  page: Page,
  pin = E2E_MESERO_PIN,
): Promise<void> {
  await page.goto("/mesero");
  const teclado = page.getByRole("group", { name: "Teclado numérico" });
  await expect(teclado).toBeVisible();
  for (const digito of pin) {
    await teclado.getByRole("button", { name: digito, exact: true }).click();
  }
  await expect(
    page.getByRole("heading", { name: /Salón/i }),
  ).toBeVisible();
}

import { expect, test } from "@playwright/test";

test("login page is reachable", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible();
  await page.getByLabel("Email").fill("ana@example.com");
  await page.getByLabel("Contraseña").fill("secreto123");
  await expect(page.getByRole("button", { name: "Entrar" })).toBeEnabled();
});

test("register page is reachable", async ({ page }) => {
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "Crear cuenta" })).toBeVisible();
});

test("un login con datos incorrectos muestra el error sin recargar", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("nadie@example.com");
  await page.getByLabel("Contraseña").fill("incorrecta1");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("Credenciales inválidas")).toBeVisible();
});

test("la home explica el producto y declara sus límites", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("comprobá cada cita");
  await expect(page.getByText(/no reemplaza el consejo de un abogado/)).toBeVisible();
  await expect(page).toHaveTitle(/LegalAI/);
});

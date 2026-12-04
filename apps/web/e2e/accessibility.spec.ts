import AxeBuilder from "@axe-core/playwright";
import { expect, Page, test } from "@playwright/test";

/**
 * Auditoría automática de accesibilidad (axe-core, reglas WCAG 2.x A y AA) sobre las
 * pantallas principales, en tema claro y oscuro. Una auditoría automática no reemplaza
 * una prueba con lector de pantalla: detecta contraste, etiquetas, nombres y roles.
 */
async function violations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
}

async function register(page: Page) {
  const email = `e2e-a11y-${Date.now()}-${Math.floor(Math.random() * 1e6)}@legal.ai`;
  await page.goto("/register");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill("secreto123");
  await page.getByRole("button", { name: "Registrarme" }).click();
  await expect(page.getByRole("heading", { name: "Subí tu primer documento" })).toBeVisible({ timeout: 30_000 });
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`accesibilidad, tema ${theme}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => {
        try {
          localStorage.setItem("legal_ai_theme", value);
        } catch {
          // sin almacenamiento
        }
      }, theme);
    });

    for (const path of ["/", "/login", "/register", "/demo"]) {
      test(`pantalla pública ${path}`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        expect(await violations(page)).toEqual([]);
      });
    }

    test("espacio de trabajo vacío, biblioteca y configuración", async ({ page }) => {
      await register(page);
      expect(await violations(page)).toEqual([]);
      await page.goto("/documents");
      await page.waitForLoadState("networkidle");
      expect(await violations(page)).toEqual([]);
      await page.goto("/settings");
      await page.waitForLoadState("networkidle");
      expect(await violations(page)).toEqual([]);
    });
  });
}

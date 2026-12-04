import { expect, test } from "@playwright/test";

test.describe("modo demostración", () => {
  test("se identifica como pregrabado, no llama a la API y no deja escribir preguntas", async ({ page }) => {
    const apiCalls: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes(":3011")) apiCalls.push(request.url());
    });
    await page.goto("/demo");

    const note = page.getByRole("note");
    await expect(note).toContainText("Modo demostración");
    await expect(note).toContainText("no se está ejecutando ninguna IA");
    await expect(page.getByLabel("Tu pregunta")).toBeDisabled();

    const first = page.getByRole("list").first().getByRole("button").first();
    await first.click();
    await expect(page.getByText("Respuesta pregrabada, no generada ahora")).toBeVisible();
    expect(apiCalls).toEqual([]);
  });

  test("una cita se abre en el PDF original, con la frase marcada, sin sesión ni API", async ({ page }) => {
    const apiCalls: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes(":3011")) apiCalls.push(request.url());
    });
    await page.goto("/demo");
    const data = await page.evaluate(async () => (await fetch("/demo/qa.json")).json());
    const entry = data.entries.find((item: { answer: { citations: unknown[] } }) => item.answer.citations.length > 0);
    await page.getByRole("button", { name: entry.question }).click();
    await page.getByRole("button", { name: "Ver en el documento" }).first().click();

    const viewer = page.getByRole("complementary", { name: "Documento y fuentes" });
    await expect(viewer.locator("canvas")).toBeVisible({ timeout: 30_000 });
    await expect(viewer.getByRole("tab")).toHaveCount(0); // sin "Texto indexado": no hay API
    await expect(viewer.locator('[data-mark="cite"]').first()).toBeVisible();
    expect(apiCalls).toEqual([]);
  });
});

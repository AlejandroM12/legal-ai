// Capturas reales de la app en ejecución. Uso:
//   node scripts/screenshots.mjs <carpeta-salida> <prefijo> <token>
// Con un token válido y un modelo local disponible, también captura una
// conversación real con su cita (flujo "workspace-answer").
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [out, prefix, token] = process.argv.slice(2);
const base = process.env.WEB_URL ?? "http://localhost:3000";
const question = process.env.CAPTURE_QUESTION;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const shots = [
  ["landing", "/", false],
  ["login", "/login", false],
  ["register", "/register", false],
  ["workspace", "/workspace", true],
  ["documents", "/documents", true],
  ["settings", "/settings", true],
];

for (const [width, height, label] of [
  [1440, 900, "desktop"],
  [390, 844, "mobile"],
]) {
  for (const scheme of label === "desktop" ? ["light", "dark"] : ["light"]) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
    const page = await context.newPage();
    const suffix = scheme === "dark" ? `${label}-dark` : label;
    for (const [name, path, authed] of shots) {
      await page.goto(base + "/login");
      await page.evaluate(([value, authedNow]) => {
        localStorage.clear();
        if (authedNow) localStorage.setItem("legal_ai_token", value);
      }, [token, authed]);
      await page.goto(base + path, { waitUntil: "networkidle" });
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${out}/${prefix}-${name}-${suffix}.png`, fullPage: name === "landing" });
    }
    if (question && label === "desktop") {
      await page.goto(base + "/login");
      await page.evaluate((value) => localStorage.setItem("legal_ai_token", value), token);
      await page.goto(base + "/workspace", { waitUntil: "networkidle" });
      await page.getByPlaceholder(/Preguntá algo/).fill(question);
      await page.getByRole("button", { name: "Enviar" }).click();
      await page.getByText("Citas textuales del documento").waitFor({ timeout: 240_000 });
      await page.screenshot({ path: `${out}/${prefix}-answer-${suffix}.png` });
      await page.getByRole("button", { name: "Ver en el documento" }).first().click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}/${prefix}-viewer-text-${suffix}.png` });
      await page.getByRole("tab", { name: "PDF" }).click();
      await page.waitForTimeout(2000);
      await page.screenshot({ path: `${out}/${prefix}-viewer-pdf-${suffix}.png` });
    }
    await context.close();
  }
}
await browser.close();

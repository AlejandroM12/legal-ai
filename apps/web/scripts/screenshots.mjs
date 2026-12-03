// Capturas reales de la app en ejecución. Uso:
//   node scripts/screenshots.mjs <carpeta-salida> <prefijo> <token> [documentId]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [out, prefix, token, documentId] = process.argv.slice(2);
const base = process.env.WEB_URL ?? "http://localhost:3000";
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const shots = [
  ["landing", "/", false],
  ["login", "/login", false],
  ["register", "/register", false],
  ["dashboard", "/dashboard", true],
  ["documents", "/documents", true],
  ...(documentId ? [["document", `/documents/${documentId}`, true]] : []),
];
for (const [width, height, label] of [
  [1440, 900, "desktop"],
  [390, 844, "mobile"],
]) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript((value) => {
    if (value) localStorage.setItem("legal_ai_token", value);
  }, token);
  const page = await context.newPage();
  for (const [name, path, authed] of shots) {
    if (!authed) await page.evaluate(() => localStorage.clear()).catch(() => {});
    await page.goto(base + path, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${prefix}-${name}-${label}.png`, fullPage: true });
  }
  await context.close();
}
await browser.close();

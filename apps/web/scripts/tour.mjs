// Recorrido completo por la aplicación real (sin mocks), con capturas y video, en escritorio y móvil.
//
//   WEB_URL=http://localhost:3000 node scripts/tour.mjs <carpeta de salida> [--no-ai]
//
// Registra una cuenta nueva, sube varios PDF a la vez, hace preguntas con Ollama, cancela una,
// abre las citas en el PDF original, corre una herramienta de análisis, exporta, cambia el tema,
// mira la configuración, provoca un error y repite lo esencial en pantalla de teléfono.
// Con --no-ai se omiten los pasos que necesitan el modelo (preguntas y análisis).
import { chromium } from "@playwright/test";
import { mkdirSync, renameSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [outArg, ...flags] = process.argv.slice(2);
const out = outArg ?? join(here, "..", "..", "..", "docs", "screenshots");
const noAi = flags.includes("--no-ai");
const base = process.env.WEB_URL ?? "http://localhost:3000";
const fixtures = join(here, "..", "e2e", "fixtures");
const demo = join(here, "..", "public", "demo");
mkdirSync(out, { recursive: true });
mkdirSync(join(out, "videos"), { recursive: true });

const log = (text) => console.log(`- ${text}`);
const email = () => `tour-${Date.now()}-${Math.floor(Math.random() * 1e5)}@legal.ai`;

async function shot(page, name) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(out, `${name}.png`) });
  log(`captura ${name}`);
}

async function register(page, address) {
  await page.goto(base + "/register");
  await page.getByLabel("Email").fill(address);
  await page.getByLabel("Contraseña").fill("secreto123");
  await page.getByRole("button", { name: "Registrarme" }).click();
  await page.getByRole("heading", { name: "Subí tu primer documento" }).waitFor();
}

async function waitProcessed(page, count) {
  await page.waitForFunction(
    (n) => document.querySelectorAll(".sidebar li .muted").length > 0 && [...document.querySelectorAll(".sidebar")].some((el) => (el.textContent.match(/\d+ pág\./g) ?? []).length >= n),
    count,
    { timeout: 240_000 },
  );
}

async function desktop(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light", recordVideo: { dir: join(out, "videos", "tmp-desktop"), size: { width: 1280, height: 800 } } });
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.accept(dialog.type() === "prompt" ? "Expediente Locaciones (ficticio)" : undefined));

  // 1. Portada y demostración sin cuenta.
  await page.goto(base + "/");
  await shot(page, "tour-01-portada");
  await page.goto(base + "/demo");
  await page.getByRole("note").waitFor();
  await shot(page, "tour-02-demo-pregrabada");
  await page.getByRole("list").first().getByRole("button").first().click();
  await page.getByRole("button", { name: "Ver en el documento" }).first().click();
  await page.locator('[data-mark="cite"]').first().waitFor({ timeout: 30_000 });
  await shot(page, "tour-03-demo-cita-en-el-pdf");

  // 2. Error de inicio de sesión.
  await page.goto(base + "/login");
  await page.getByLabel("Email").fill("nadie@legal.ai");
  await page.getByLabel("Contraseña").fill("incorrecta1");
  await page.getByRole("button", { name: /Entrar|Iniciar sesión/ }).first().click();
  await page.getByRole("alert").filter({ hasText: /inválid|incorrect|Credenciales/i }).first().waitFor({ timeout: 15_000 });
  await shot(page, "tour-04-error-de-login");

  // 3. Registro y primer uso.
  await register(page, email());
  await shot(page, "tour-05-primer-uso");

  // 4. Expediente y carga múltiple.
  await page.getByRole("button", { name: "Nuevo expediente" }).click();
  await page.waitForTimeout(800);
  const files = [
    join(demo, "contrato-locacion.pdf"),
    join(demo, "adenda-contrato.pdf"),
    join(fixtures, "tabla-honorarios.pdf"),
    join(fixtures, "dos-columnas-entrelazadas.pdf"),
    join(fixtures, "pagina-rotada.pdf"),
  ];
  await page.getByLabel("Elegir archivos PDF").setInputFiles(files);
  await page.waitForTimeout(1200);
  await shot(page, "tour-06-carga-multiple-en-proceso");
  await waitProcessed(page, files.length);
  await shot(page, "tour-07-documentos-listos");

  if (!noAi) {
    // 5. Pregunta con streaming y cita.
    await page.getByRole("button", { name: /contrato-locacion\.pdf/ }).first().click();
    await page.getByPlaceholder(/Preguntá algo/).fill("¿Cuál es el alquiler mensual?");
    await page.getByRole("button", { name: "Enviar" }).click();
    await page.getByText(/Buscando en los documentos|Redactando la respuesta/).first().waitFor({ timeout: 30_000 });
    await shot(page, "tour-08-respuesta-en-curso");
    await page.getByText("Citas textuales del documento").waitFor({ timeout: 300_000 });
    await shot(page, "tour-09-respuesta-con-cita");

    // 6. Cita en el PDF original: marcado, zoom, búsqueda y ampliación.
    await page.getByRole("button", { name: "Ver en el documento" }).first().click();
    await page.locator('[data-mark="cite"]').first().waitFor({ timeout: 30_000 });
    await shot(page, "tour-10-cita-marcada-en-el-pdf");
    const viewer = page.getByRole("complementary", { name: "Documento y fuentes" });
    await viewer.getByRole("button", { name: "Acercar" }).click();
    await viewer.getByLabel("Buscar en el documento").fill("interes punitorio");
    await viewer.getByRole("button", { name: "Buscar", exact: true }).click();
    await page.waitForTimeout(1500);
    await shot(page, "tour-11-visor-zoom-y-busqueda");
    await viewer.getByRole("button", { name: "Ampliar el visor" }).click();
    await shot(page, "tour-12-visor-ampliado");
    await page.keyboard.press("Escape");

    // 7. Cancelar una respuesta.
    await page.getByPlaceholder(/Preguntá algo/).fill("¿Qué interés punitorio se aplica por la mora?");
    await page.getByRole("button", { name: "Enviar" }).click();
    await page.getByRole("button", { name: "Detener" }).waitFor();
    await page.waitForTimeout(3500);
    await page.getByRole("button", { name: "Detener" }).click();
    await shot(page, "tour-13-respuesta-cancelada");

    // 8. Análisis (lento: varias llamadas al modelo) y exportación.
    await page.getByRole("tab", { name: "Análisis" }).click();
    await page.getByLabel(/Fechas/).check();
    await shot(page, "tour-14-analisis-herramientas");
    await page.getByRole("button", { name: "Ejecutar" }).click();
    await page.getByRole("button", { name: "Exportar informe" }).waitFor({ timeout: 420_000 });
    await shot(page, "tour-15-analisis-resultado");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar informe" }).click();
    log(`exportado: ${(await download).suggestedFilename()}`);
  }

  // 9. Biblioteca, configuración y tema oscuro.
  await page.goto(base + "/documents");
  await shot(page, "tour-16-biblioteca");
  await page.goto(base + "/settings");
  await page.getByRole("heading", { name: "Perfil de configuración" }).waitFor();
  await shot(page, "tour-17-configuracion");
  await page.getByRole("button", { name: /tema oscuro/i }).click();
  await page.goto(base + "/workspace");
  await page.waitForTimeout(1500);
  await shot(page, "tour-18-tema-oscuro");

  await context.close();
  return page.video();
}

async function mobile(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "light", recordVideo: { dir: join(out, "videos", "tmp-mobile"), size: { width: 390, height: 844 } } });
  const page = await context.newPage();
  await page.goto(base + "/");
  await shot(page, "tour-m01-portada");
  await page.goto(base + "/demo");
  await page.getByRole("note").waitFor();
  await page.getByRole("list").first().getByRole("button").first().click();
  await shot(page, "tour-m02-demo");
  await page.getByRole("button", { name: "Ver en el documento" }).first().click();
  await page.locator('[data-mark="cite"]').first().waitFor({ timeout: 30_000 });
  await shot(page, "tour-m03-demo-cita");
  await register(page, email());
  await shot(page, "tour-m04-primer-uso");
  await page.getByLabel("Elegir archivos PDF").setInputFiles([join(demo, "contrato-locacion.pdf")]).catch(() => undefined);
  await page.getByRole("button", { name: "Mostrar la barra lateral" }).click().catch(() => undefined);
  await shot(page, "tour-m05-barra-lateral");
  await context.close();
  return page.video();
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const videos = [];
for (const [name, run] of [["escritorio", desktop], ["movil", mobile]]) {
  try {
    const video = await run(browser);
    if (video) videos.push([name, await video.path()]);
  } catch (error) {
    console.error(`FALLÓ el recorrido ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}
await browser.close();
for (const [name, path] of videos) {
  renameSync(path, join(out, "videos", `recorrido-${name}.webm`));
  log(`video recorrido-${name}.webm`);
}
for (const folder of readdirSync(join(out, "videos")).filter((f) => f.startsWith("tmp-"))) {
  try {
    (await import("node:fs")).rmSync(join(out, "videos", folder), { recursive: true, force: true });
  } catch {
    /* ya no está */
  }
}

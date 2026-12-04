import { expect, Locator, Page, test } from "@playwright/test";
import path from "path";

const fixture = (name: string) => path.join(__dirname, "fixtures", name);

async function start(page: Page, files: string[]) {
  const email = `e2e-viewer-${Date.now()}-${Math.floor(Math.random() * 1e6)}@legal.ai`;
  await page.goto("/register");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill("secreto123");
  await page.getByRole("button", { name: "Registrarme" }).click();
  await expect(page.getByRole("heading", { name: "Subí tu primer documento" })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Elegir archivos PDF").setInputFiles(files.map(fixture));
  // Cada documento queda indexado (los de una página muestran "1 pág.").
  await expect(page.getByText(/\d+ pág\./)).toHaveCount(files.length, { timeout: 90_000 });
}

async function openDocument(page: Page, name: string) {
  await page.getByRole("button", { name }).first().click();
  const viewer = page.getByRole("complementary", { name: "Documento y fuentes" });
  await expect(viewer).toBeVisible();
  await expect(viewer.locator("canvas")).toBeVisible({ timeout: 30_000 });
  return viewer;
}

async function search(viewer: Locator, term: string) {
  await viewer.getByLabel("Buscar en el documento").fill(term);
  await viewer.getByRole("button", { name: "Buscar", exact: true }).click();
}

/** Texto de la capa del PDF que queda debajo de las marcas de cierto tipo. */
async function textUnder(page: Page, kind: string) {
  return page.evaluate((markKind) => {
    const marks = [...document.querySelectorAll(`[data-mark="${markKind}"]`)].map((node) => node.getBoundingClientRect());
    const spans = [...document.querySelectorAll(".textLayer > span")] as HTMLElement[];
    return spans
      .filter((span) => {
        const box = span.getBoundingClientRect();
        return marks.some((m) => box.left < m.right && box.right > m.left && box.top < m.bottom && box.bottom > m.top);
      })
      .map((span) => span.textContent)
      .join(" ");
  }, kind);
}

test.describe("visor del PDF original", () => {
  test("tabla: la búsqueda marca la celda y navega entre resultados", async ({ page }) => {
    await start(page, ["tabla-honorarios.pdf"]);
    const viewer = await openDocument(page, "tabla-honorarios.pdf");
    await search(viewer, "Honorarios de escritura");
    await expect(viewer.getByRole("status")).toContainText("Resultado 1 de 1");
    await expect(viewer.locator('[data-mark="active"]').first()).toBeVisible();
    expect(await textUnder(page, "active")).toContain("Honorarios de escritura");
    // El monto de la misma fila no se marca: solo lo buscado.
    expect(await textUnder(page, "active")).not.toContain("450.000");
  });

  test("dos columnas en orden de lectura: marca una frase que ocupa varias líneas", async ({ page }) => {
    await start(page, ["dos-columnas-ordenadas.pdf"]);
    const viewer = await openDocument(page, "dos-columnas-ordenadas.pdf");
    await search(viewer, "deposito de garantia equivale a dos meses de alquiler y se restituye");
    await expect(viewer.getByRole("status")).toContainText("Resultado 1 de 1");
    const marked = await textUnder(page, "active");
    expect(marked).toContain("restituye");
    expect(marked).not.toContain("limpieza");
  });

  test("dos columnas entrelazadas en el archivo: se leen en orden y la marca no mezcla columnas", async ({ page }) => {
    await start(page, ["dos-columnas-entrelazadas.pdf"]);
    const viewer = await openDocument(page, "dos-columnas-entrelazadas.pdf");
    await search(viewer, "deposito de garantia equivale a dos meses de alquiler y se restituye");
    await expect(viewer.getByRole("status")).toContainText("Resultado 1 de 1");
    const marked = await textUnder(page, "active");
    expect(marked).toContain("restituye");
    expect(marked).not.toContain("limpieza");
  });

  test("página rotada: se dibuja de lado y la marca cae sobre el texto correcto", async ({ page }) => {
    await start(page, ["pagina-rotada.pdf"]);
    const viewer = await openDocument(page, "pagina-rotada.pdf");
    await viewer.getByRole("button", { name: "Página siguiente" }).click();
    await expect(viewer.getByRole("spinbutton", { name: "Página" })).toHaveValue("2");
    await expect(viewer.getByRole("img", { name: "Página 2 del documento" })).toBeVisible();
    const box = await viewer.getByRole("img", { name: "Página 2 del documento" }).boundingBox();
    expect(box && box.width > box.height).toBe(true); // 90 grados: apaisada
    await search(viewer, "confidencialidad rige por cinco");
    await expect(viewer.locator('[data-mark="active"]').first()).toBeVisible();
    expect(await textUnder(page, "active")).toContain("cinco");
    // Toda marca queda dentro de la página dibujada.
    const inside = await page.evaluate(() => {
      const canvas = document.querySelector(".pdf-page canvas")!.getBoundingClientRect();
      return [...document.querySelectorAll('[data-mark]')].every((node) => {
        const r = node.getBoundingClientRect();
        return r.left >= canvas.left - 2 && r.right <= canvas.right + 2 && r.top >= canvas.top - 2 && r.bottom <= canvas.bottom + 2;
      });
    });
    expect(inside).toBe(true);
  });

  test("numeración impresa distinta de la física", async ({ page }) => {
    await start(page, ["numeracion-impresa.pdf"]);
    const viewer = await openDocument(page, "numeracion-impresa.pdf");
    await viewer.getByRole("spinbutton", { name: "Página" }).fill("3");
    await expect(viewer.getByText("Página impresa 8")).toBeVisible();
    await search(viewer, "plazo de preaviso");
    await expect(viewer.getByRole("status")).toContainText("pág. 3");
  });

  test("escaneo: sin texto para buscar y lo dice", async ({ page }) => {
    await start(page, ["escaneo-simulado.pdf"]);
    const viewer = await openDocument(page, "escaneo-simulado.pdf");
    await search(viewer, "garantia");
    await expect(viewer.getByRole("status")).toContainText("escaneado no tiene texto");
    await expect(viewer.locator("[data-mark]")).toHaveCount(0);
  });

  test("zoom y ampliación", async ({ page }) => {
    await start(page, ["tabla-honorarios.pdf"]);
    const viewer = await openDocument(page, "tabla-honorarios.pdf");
    const canvas = viewer.getByRole("img", { name: "Página 1 del documento" });
    const before = (await canvas.boundingBox())!.width;
    await viewer.getByRole("button", { name: "Acercar" }).click();
    await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(before);
    await viewer.getByRole("button", { name: "Ajustar al ancho de la pantalla" }).click();
    await expect.poll(async () => Math.round((await canvas.boundingBox())!.width)).toBe(Math.round(before));

    // Con zoom mayor al ancho del panel, el borde izquierdo de la página no queda recortado.
    for (let i = 0; i < 4; i += 1) await viewer.getByRole("button", { name: "Acercar" }).click();
    await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(before * 1.8);
    const edges = await page.evaluate(() => {
      const scroller = document.querySelector(".pdf-scroll")!.getBoundingClientRect();
      const sheet = document.querySelector(".pdf-page")!.getBoundingClientRect();
      return { scroller: scroller.left, sheet: sheet.left };
    });
    expect(edges.sheet).toBeGreaterThanOrEqual(edges.scroller - 1);
    await viewer.getByRole("button", { name: "Ajustar al ancho de la pantalla" }).click();

    await viewer.getByRole("button", { name: "Ampliar el visor" }).click();
    const size = page.viewportSize()!;
    await expect.poll(async () => (await viewer.boundingBox())!.width).toBeGreaterThanOrEqual(size.width - 2);
    await page.keyboard.press("Escape");
    await expect(viewer.getByRole("button", { name: "Ampliar el visor" })).toBeVisible();
  });
});

test("una cita sobre un escaneo abre la página y explica que no puede marcarla", async ({ page }) => {
  await start(page, ["escaneo-simulado.pdf"]);
  await page.getByPlaceholder(/Preguntá algo/).fill("¿Cuál es el monto de la garantia?");
  await page.getByRole("button", { name: "Enviar" }).click();
  await page.getByRole("button", { name: "Ver en el documento" }).first().click({ timeout: 60_000 });
  const viewer = page.getByRole("complementary", { name: "Documento y fuentes" });
  await expect(viewer.getByText(/imagen escaneada, sin texto seleccionable/)).toBeVisible({ timeout: 30_000 });
  await expect(viewer.locator("[data-mark]")).toHaveCount(0);
});

test("una cita sobre columnas entrelazadas se marca completa y sin mezclar columnas", async ({ page }) => {
  await start(page, ["dos-columnas-entrelazadas.pdf"]);
  await page.getByPlaceholder(/Preguntá algo/).fill("¿Cuándo se restituye el deposito de garantia?");
  await page.getByRole("button", { name: "Enviar" }).click();
  await page.getByRole("button", { name: "Ver en el documento" }).first().click({ timeout: 60_000 });
  const viewer = page.getByRole("complementary", { name: "Documento y fuentes" });
  await expect(viewer.locator('[data-mark="cite"]').first()).toBeVisible({ timeout: 30_000 });
  const marked = await textUnder(page, "cite");
  expect(marked).toContain("restituye");
  expect(marked).not.toContain("limpieza");
});

test("si la cita no está en la capa de texto del PDF, muestra la página sin marcar y lo explica", async ({ page }) => {
  await start(page, ["tabla-honorarios.pdf"]);
  const documentId = await page.evaluate(async () => {
    const response = await fetch("http://localhost:3011/documents", { credentials: "include" });
    return ((await response.json()) as { id: string }[])[0].id;
  });
  // Respuesta simulada del backend (solo la interfaz): la cita verificada contra el texto
  // indexado no aparece en la capa de texto del PDF.
  await page.route("**/conversations/*/messages", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const message = {
      id: "stub-1",
      role: "assistant",
      content: "Respuesta de prueba.",
      createdAt: new Date().toISOString(),
      abstained: false,
      verification: "verified",
      warnings: [],
      citations: [
        {
          documentId,
          filename: "tabla-honorarios.pdf",
          page: 1,
          pageLabel: null,
          chunkId: "stub-chunk",
          heading: null,
          quote: "Esta frase no esta escrita en la pagina del PDF",
          text: "",
          quoteStart: null,
          quoteEnd: null,
        },
      ],
    };
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: [{ type: "start", userMessageId: "stub-0" }, { type: "final", message }].map((e) => JSON.stringify(e)).join("\n") + "\n",
    });
  });
  await page.getByPlaceholder(/Preguntá algo/).fill("¿Qué dice la tabla?");
  await page.getByRole("button", { name: "Enviar" }).click();
  await page.getByRole("button", { name: "Ver en el documento" }).first().click({ timeout: 30_000 });
  const viewer = page.getByRole("complementary", { name: "Documento y fuentes" });
  await expect(viewer.getByText(/No pude ubicar la cita exacta sobre el PDF/)).toBeVisible({ timeout: 30_000 });
  await expect(viewer.locator("[data-mark]")).toHaveCount(0);
  await expect(viewer.getByRole("img", { name: "Página 1 del documento" })).toBeVisible();
});

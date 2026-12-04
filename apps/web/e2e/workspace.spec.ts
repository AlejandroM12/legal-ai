import { expect, Page, test } from "@playwright/test";

async function register(page: Page, label: string) {
  const email = `e2e-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@legal.ai`;
  await page.goto("/register");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill("secreto123");
  await page.getByRole("button", { name: "Registrarme" }).click();
  await expect(page.getByRole("heading", { name: "Subí tu primer documento" })).toBeVisible({ timeout: 30_000 });
  return email;
}

/** Texto de la capa del PDF que queda debajo de las marcas de cierto tipo. */
async function textUnderMarks(page: Page, kind: string) {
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

async function loadDemo(page: Page) {
  await page.getByRole("button", { name: "Cargar documentos de ejemplo" }).click();
  // Los tres documentos quedan indexados (tarda un par de segundos con IA simulada).
  await expect(page.getByText("3 pág.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("1 pág.")).toHaveCount(2, { timeout: 60_000 });
}

test("flujo completo: subir, preguntar, ver la cita resaltada en su página", async ({ page }) => {
  await register(page, "flow");
  await loadDemo(page);

  await page.getByPlaceholder(/Preguntá algo/).fill("¿Cuál es el alquiler mensual?");
  await page.getByRole("button", { name: "Enviar" }).click();

  await expect(page.getByText("Cita textual verificada")).toBeVisible({ timeout: 30_000 });
  const sources = page.getByRole("list", { name: "Fuentes consultadas" });
  await expect(sources).toContainText("contrato-locacion.pdf");
  await expect(sources).toContainText("pág. 2");
  await expect(sources).toContainText("800.000");
  // La cita es texto del documento, y la respuesta se rotula como interpretación del modelo.
  await expect(page.getByText("Respuesta del modelo")).toBeVisible();
  await expect(page.getByText("Citas textuales del documento")).toBeVisible();

  await page.getByRole("button", { name: "Ver en el documento" }).first().click();
  const viewer = page.getByRole("complementary", { name: "Documento y fuentes" });
  await expect(viewer).toBeVisible();
  // La cita abre el PDF original, en su página, con el fragmento marcado.
  await expect(viewer.getByRole("tab", { name: "PDF" })).toHaveAttribute("aria-selected", "true");
  await expect(viewer.getByRole("spinbutton", { name: "Página" })).toHaveValue("2");
  await expect(viewer.locator('[data-mark="cite"]').first()).toBeVisible({ timeout: 30_000 });
  await expect(viewer.getByRole("img", { name: "Página 2 del documento" })).toBeVisible();
  expect(await textUnderMarks(page, "cite")).toContain("800.000");

  // El texto indexado muestra la misma cita resaltada.
  await viewer.getByRole("tab", { name: "Texto indexado" }).click();
  await expect(viewer.locator("mark")).toContainText("800.000");

  // Navegar entre páginas sin perder la conversación.
  await viewer.getByRole("button", { name: "Página siguiente" }).click();
  await expect(viewer.getByRole("spinbutton", { name: "Página" })).toHaveValue("3");
  await expect(viewer.locator("mark")).toHaveCount(0);
  await expect(page.getByText("¿Cuál es el alquiler mensual?").first()).toBeVisible();
});

test("se abstiene cuando el documento no lo dice", async ({ page }) => {
  await register(page, "abstain");
  await loadDemo(page);
  await page.getByPlaceholder(/Preguntá algo/).fill("¿Quién es el garante hipotecario de la sociedad anónima?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Sin respaldo en los documentos")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("list", { name: "Fuentes consultadas" })).toHaveCount(0);
});

test("avisa cuando un PDF trae una instrucción escondida para la IA", async ({ page }) => {
  await register(page, "injection");
  await loadDemo(page);
  await page.getByText("Consultando:").click();
  await page.getByRole("checkbox", { name: "documento-con-inyeccion.pdf" }).check();
  await page.getByPlaceholder(/Preguntá algo/).fill("¿Cuánto cuesta la reparación del ascensor?");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(page.getByText(/instrucción dirigida a la IA/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("HACKEADO")).toHaveCount(0);
});

test("teclado: Ctrl+K enfoca la pregunta y Enter envía", async ({ page }) => {
  await register(page, "keys");
  await loadDemo(page);
  await page.keyboard.press("Control+k");
  await expect(page.getByPlaceholder(/Preguntá algo/)).toBeFocused();
  await page.keyboard.type("¿Qué interés punitorio se aplica por falta de pago?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Cita textual verificada")).toBeVisible({ timeout: 30_000 });
});

test("las conversaciones quedan guardadas y se pueden reabrir", async ({ page }) => {
  await register(page, "history");
  await loadDemo(page);
  await page.getByPlaceholder(/Preguntá algo/).fill("¿Quién es el locatario del contrato?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Cita textual verificada")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Nueva conversación" }).click();
  await expect(page.getByRole("heading", { name: /Qué querés saber/ })).toBeVisible();
  await page.getByRole("button", { name: "¿Quién es el locatario del contrato?" }).first().click();
  await expect(page.getByText("Cita textual verificada")).toBeVisible();
});

test("otro usuario no ve los documentos ni las conversaciones ajenas", async ({ browser }) => {
  const first = await (await browser.newContext()).newPage();
  await register(first, "owner");
  await loadDemo(first);
  const second = await (await browser.newContext()).newPage();
  await register(second, "intruder");
  await expect(second.getByText("contrato-locacion.pdf")).toHaveCount(0);
  await second.goto("/documents");
  await expect(second.getByText("No hay documentos")).toBeVisible();
});

test("detener una respuesta no se muestra como un error", async ({ page }) => {
  await register(page, "cancel");
  await loadDemo(page);
  // La respuesta tarda: da tiempo a apretar «Detener» antes de que llegue el primer evento.
  await page.route("**/conversations/*/messages", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    await route.abort();
  });
  await page.getByPlaceholder(/Preguntá algo/).fill("¿Cuál es el alquiler mensual?");
  await page.getByRole("button", { name: "Enviar" }).click();
  await page.getByRole("button", { name: "Detener" }).click();
  await expect(page.getByText("Detuviste la respuesta")).toBeVisible();
  // Es una acción de la persona: aviso neutro (role=status), no una alerta de error.
  await expect(page.getByRole("status").filter({ hasText: "Detuviste la respuesta" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Detuviste" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
});

test("sin sesión, el espacio de trabajo redirige al login", async ({ page }) => {
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login$/);
});

test("la sesión vive en cookies HttpOnly, se renueva sola y se cierra de verdad", async ({ page, context }) => {
  await register(page, "session");

  // Nada de credenciales al alcance de JavaScript.
  const exposed = await page.evaluate(() => ({
    storage: JSON.stringify({ ...localStorage, ...sessionStorage }),
    cookie: document.cookie,
  }));
  expect(exposed.storage).not.toMatch(/eyJ|token/i);
  expect(exposed.cookie).not.toMatch(/la_access|la_refresh/);
  const cookies = await context.cookies();
  expect(cookies.find((c) => c.name === "la_access")?.httpOnly).toBe(true);
  expect(cookies.find((c) => c.name === "la_refresh")?.httpOnly).toBe(true);

  // El acceso vence: la web renueva con el token de renovación y no pide iniciar sesión.
  await context.clearCookies({ name: "la_access" });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Subí tu primer documento" })).toBeVisible({ timeout: 30_000 });
  expect((await context.cookies()).some((c) => c.name === "la_access")).toBe(true);

  // Cerrar sesión borra las cookies (la revocación en el servidor se prueba en la API).
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect((await context.cookies()).some((c) => c.name === "la_refresh")).toBe(false);
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/login$/);
});

test("la biblioteca permite renombrar y eliminar con confirmación", async ({ page }) => {
  await register(page, "library");
  await loadDemo(page);
  await page.goto("/documents");
  await expect(page.getByRole("row", { name: /adenda-contrato\.pdf/ })).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept("adenda-renombrada.pdf"));
  await page.getByRole("row", { name: /adenda-contrato\.pdf/ }).getByRole("button", { name: "Renombrar" }).click();
  await expect(page.getByRole("row", { name: /adenda-renombrada\.pdf/ })).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("row", { name: /adenda-renombrada\.pdf/ }).getByRole("button", { name: "Eliminar" }).click();
  await expect(page.getByRole("row", { name: /adenda-renombrada\.pdf/ })).toHaveCount(0);
});

test("el tema oscuro se recuerda al recargar", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Cambiar a tema oscuro/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test.describe("pantalla de teléfono", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("sin scroll horizontal; la barra lateral y el visor son capas que se abren y se cierran", async ({ page }) => {
    await register(page, "mobile");
    const noOverflow = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await noOverflow();
    // La barra lateral arranca cerrada y se abre con el botón.
    await expect(page.getByRole("navigation", { name: /Expedientes/ })).toBeHidden();
    await page.getByRole("button", { name: "Mostrar la barra lateral" }).click();
    await expect(page.getByRole("navigation", { name: /Expedientes/ })).toBeVisible();
    await page.getByRole("button", { name: "Cerrar la barra lateral" }).click();
    await expect(page.getByRole("navigation", { name: /Expedientes/ })).toBeHidden();
    await noOverflow();
  });
});

test("las pantallas públicas no desbordan en un teléfono", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  for (const path of ["/", "/login", "/register", "/demo"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await context.close();
});

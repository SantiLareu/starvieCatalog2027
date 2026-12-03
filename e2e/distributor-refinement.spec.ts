import { expect, test, type Locator, type Page, type Route } from "@playwright/test";

/**
 * Refinamiento visual de distribuidores (S1/S2/S3/S5):
 * - el header no muestra porcentajes y separa "Salir" del carrito;
 * - el carrito separa la lista y el neto de la cotización, sin precios públicos;
 * - la ficha del producto y el carrito muestran el precio DISTRIBUIDOR
 *   cotizado por el servidor.
 *
 * La sesión y la cotización están simuladas en el navegador: ninguna
 * petición real sale a la red y NINGÚN endpoint de pedidos se invoca.
 */

const LIST_PRICE = 372000;
const NET_UNIT_PRICE = 297600;
const DISCOUNT_PERCENT = 20;
/**
 * Identificador opaco de sesión que devuelve el backend: es la prueba de
 * continuidad que el checkout del canal distribuidor exige. Valor fijo y
 * FICTICIO (no es una credencial ni existe ninguna cuenta real detrás).
 */
const SESSION_ID = "test-session-id-0001";

/**
 * Cabeceras CORS de la respuesta simulada: el cliente consulta con
 * `credentials: "include"` contra otro origen, así que la respuesta mock
 * debe permitirlo o el navegador rechaza la lectura y la sesión simulada
 * nunca se autentica.
 */
function corsHeaders(route: Route): Record<string, string> {
  const origin = route.request().headers()["origin"];
  return {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "Content-Type, Accept, X-Requested-With",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
}

type QuoteRequest = { productId: string; qty: number };

async function mockDistributor(page: Page, {
  listUnitPrice = LIST_PRICE,
  pendingProducts = new Set(["power balance"]),
  beforeQuote,
}: {
  listUnitPrice?: number;
  pendingProducts?: ReadonlySet<string>;
  beforeQuote?: (quote: QuoteRequest) => Promise<void>;
} = {}) {
  const orderCalls: string[] = [];
  const quotes: QuoteRequest[] = [];
  // Bloqueo general: cualquier host que no sea el servidor local se corta.
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if ((url.hostname === "127.0.0.1" || url.hostname === "localhost") && !url.pathname.startsWith("/api/")) {
      await route.continue();
      return;
    }
    orderCalls.push(url.pathname);
    await route.abort();
  });
  // Los casos visuales nunca envían el formulario, pero montan el widget.
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", route => route.fulfill({
    contentType: "application/javascript",
    body: 'window.turnstile = { render: () => "mock-widget", remove: () => {}, reset: () => {} };',
  }));
  // Ningún pedido, ni público ni de distribuidores.
  await page.route("**/api/orders", async (route) => {
    orderCalls.push(route.request().url());
    await route.abort();
  });
  await page.route("**/api/distributor/orders", async (route) => {
    orderCalls.push(route.request().url());
    await route.abort();
  });
  await page.route("**/api/distributor/login", async (route) => {
    orderCalls.push(route.request().url());
    await route.abort();
  });
  // Sesión del servidor: el contrato exacto del frontend es
  // { ok, authenticated, discountPercent, expiresAt } (ver types.ts y
  // fetchDistributorSession). El frontend NO espera un csrfToken en la
  // sesión: la defensa CSRF de las mutaciones es el header
  // "X-Requested-With: distributor" (ver client.ts).
  await page.route("**/api/distributor/session", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: corsHeaders(route),
      body: JSON.stringify({
        ok: true,
        authenticated: true,
        discountPercent: DISCOUNT_PERCENT,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        sessionId: SESSION_ID,
      }),
    });
  });
  // Cotización: el precio neto lo manda el servidor, para la cantidad pedida.
  await page.route("**/api/distributor/quote*", async (route) => {
    const url = new URL(route.request().url());
    const productId = url.searchParams.get("productId") ?? "";
    const qty = Number(url.searchParams.get("qty") ?? "1");
    quotes.push({ productId, qty });
    await beforeQuote?.({ productId, qty });
    const pending = pendingProducts.has(productId);
    const netSubtotal = pending ? null : NET_UNIT_PRICE * qty;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: corsHeaders(route),
      body: JSON.stringify({
        ok: true,
        currency: "ARS",
        discountPercent: DISCOUNT_PERCENT,
        lines: [
          {
            productId,
            qty,
            listUnitPrice: pending ? null : listUnitPrice,
            netUnitPrice: pending ? null : NET_UNIT_PRICE,
            netSubtotal,
          },
        ],
        listTotal: pending ? null : listUnitPrice * qty,
        netTotal: netSubtotal,
      }),
    });
  });
  return { orderCalls, quotes };
}

async function seedCart(page: Page, ...lines: QuoteRequest[]) {
  await page.addInitScript(
    (items) => localStorage.setItem("starvie-cart-v1", JSON.stringify(items)),
    lines,
  );
}

async function openCart(page: Page) {
  await page.getByRole("button", { name: /Abrir pedido/ }).first().click();
  return page.getByRole("dialog", { name: "Pedido", exact: true });
}

async function openCheckout(page: Page, cart: Locator) {
  await cart.getByRole("button", { name: "Finalizar pedido", exact: true }).click();
  const checkout = page.getByRole("dialog", { name: "Finalizar pedido", exact: true });
  await expect(checkout.getByText(/^Pedido de distribuidor: el importe final/)).toHaveCount(0);
  return checkout;
}

async function expectAmountsOnOneLine(amounts: Locator) {
  const fits = await amounts.evaluateAll(elements => elements.map(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0);
    const panel = element.closest(".checkout-summary, .cart-drawer")!.getBoundingClientRect();
    return rects.length > 0 && rects.every(rect =>
      Math.abs(rect.bottom - rects[0].bottom) < 1 && rect.left >= panel.left && rect.right <= panel.right + 1,
    );
  }));
  expect(fits.length).toBeGreaterThan(0);
  expect(fits).not.toContain(false);
}

async function expectEditorialLedger(summary: Locator) {
  const list = summary.locator(".distributor-ledger__list .distributor-ledger__amount");
  const net = summary.locator(".distributor-ledger__net .distributor-ledger__amount");
  await expect(list).toHaveCSS("color", "rgb(182, 185, 191)");
  await expect(net).toHaveCSS("color", "rgb(240, 164, 156)");
  await expect(summary.locator(".distributor-ledger__net")).toHaveCSS("border-top-width", "1px");
  const fontSize = (locator: Locator) => locator.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  expect(await fontSize(net)).toBeGreaterThan(await fontSize(list));
  await expect(summary).not.toContainText(/%|descuento/i);
}

test.describe("Refinamiento de distribuidores", () => {
  test("el header dice sólo «Distribuidor» y separa «Salir» del carrito", async ({ page }) => {
    await mockDistributor(page);
    await page.goto("/");
    const badge = page.locator(".distributor-account__badge");
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText("Distribuidor");
    await expect(page.locator(".catalog-toolbar")).not.toContainText("%");
    const logout = page.getByRole("button", { name: "Salir" });
    await expect(logout).toBeVisible();
    // "Salir" y el carrito no se pisan: el distintivo del grupo ocupa su lugar.
    const logoutBox = await logout.boundingBox();
    const cartBox = await page.locator(".cart-button").boundingBox();
    expect(logoutBox).not.toBeNull();
    expect(cartBox).not.toBeNull();
    expect(logoutBox!.x + logoutBox!.width).toBeLessThanOrEqual(cartBox!.x);
  });

  test("el carrito separa el subtotal de lista del neto cotizado por el servidor", async ({ page }) => {
    const { orderCalls } = await mockDistributor(page);
    await seedCart(page, { productId: "eternal", qty: 5 });
    await page.goto("/");
    await page.getByRole("button", { name: /Abrir pedido/ }).first().click();
    const drawer = page.getByRole("dialog", { name: "Pedido" });
    await expect(drawer).toBeVisible();
    const line = drawer.locator(".cart-line").first();
    // 5 × 297.600 = 1.488.000 (el precio lista daría 1.860.000).
    await expect(line).toContainText("$ 1.488.000,00");
    await expect(line.locator(".distributor-ledger__list dd")).toHaveText("$ 1.860.000,00");
    await expect(line).toContainText("Distribuidor $ 297.600,00 c/u");
    await expect(drawer.getByRole("region", { name: "Subtotales del pedido" })).toBeVisible();
    expect(orderCalls).toEqual([]);
  });

  test("la ficha y el carrito muestran el precio distribuidor cotizado", async ({ page }) => {
    const productId = "eternal";
    const response = await page.request.get("/products.json");
    expect(response.ok()).toBe(true);
    const catalog = await response.json();
    const product = (catalog.products as { id: string; nombre: string; precio: number | null }[])
      .find(({ id }) => id === productId);
    if (!product || product.precio == null || product.precio <= 0) {
      throw new Error("Eternal debe tener un precio de lista para comprobar la cotización");
    }
    const { orderCalls, quotes } = await mockDistributor(page, { listUnitPrice: product.precio });
    await seedCart(page, { productId, qty: 5 });
    await page.goto("/");
    await page.getByRole("button", { name: "Ir a una página" }).click();
    await page.locator("#page-number").fill("15");
    await page.locator(".page-picker button[type='submit']").click();
    await expect(page.getByTestId("page-indicator")).toContainText("15");
    const hotspot = page.locator(`[data-product-id="${productId}"]:visible`).first();
    const ficha = page.getByRole("dialog", { name: product.nombre, exact: true });
    await expect(async () => {
      await hotspot.click();
      await expect(ficha).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 12_000 });

    const list = ficha.locator(".product-price--list");
    const net = ficha.locator('.product-price--net[data-has-net="true"]');
    const listAmount = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(product.precio);
    await expect(list.getByText("Precio lista", { exact: true })).toBeVisible();
    await expect(list.locator(".product-price__amount")).toHaveText(`$ ${listAmount}`);
    await expect.poll(() => quotes).toContainEqual({ productId, qty: 1 });
    await expect(net.getByText("Precio distribuidor", { exact: true })).toBeVisible();
    await expect(net.locator(".product-price__amount")).toHaveText("$ 297.600");
    await expect(net.locator(".product-price__discount")).toHaveText("−20%");
    /* La ficha es un modal con su propio fondo (modal-backdrop): el carrito
       queda debajo y no se puede pulsar. Se cierra con su control real
       («Cerrar ficha»), como haría la persona usuaria, y recién después se
       abre el carrito. */
    await page.getByRole("button", { name: "Cerrar ficha" }).click();
    await expect(page.locator(".product-modal")).toHaveCount(0);
    /* El carrito muestra el mismo importe cotizado, por línea. */
    await page.getByRole("button", { name: /Abrir pedido/ }).first().click();
    const drawer = page.getByRole("dialog", { name: "Pedido" });
    await expect(drawer).toBeVisible();
    await expect.poll(() => quotes).toContainEqual({ productId, qty: 5 });
    await expect(drawer.locator(".cart-line").first()).toContainText("Distribuidor $ 297.600,00 c/u");
    /* Ningún pedido: sólo lecturas. */
    expect(orderCalls).toEqual([]);
  });

  test("todas las cotizaciones muestran el ledger editorial sin partir ni recortar los importes", async ({ page, isMobile }, testInfo) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 740 });
    const { orderCalls } = await mockDistributor(page);
    await seedCart(page, { productId: "eternal", qty: 100 }, { productId: "raptor+", qty: 200 });
    await page.goto("/");
    const cart = await openCart(page);
    const cartSummary = cart.getByRole("region", { name: "Subtotales del pedido" });
    await expect(cartSummary.locator("dd")).toHaveText(["$ 111.600.000,00", "$ 89.280.000,00"]);
    await expectAmountsOnOneLine(cart.locator(".distributor-ledger__amount"));
    await expectEditorialLedger(cartSummary);
    await expect(cart).toHaveCSS("background-color", "rgb(17, 18, 20)");
    await cart.screenshot({ path: testInfo.outputPath("carrito.png"), animations: "disabled" });
    const checkout = await openCheckout(page, cart);
    const checkoutSummary = checkout.getByRole("region", { name: "Subtotales del pedido" });
    await expect(checkout.locator(".checkout-line .distributor-ledger__list dd")).toHaveText(["$ 37.200.000,00", "$ 74.400.000,00"]);
    await expect(checkout.locator(".checkout-line .distributor-ledger__net dd")).toHaveText(["$ 29.760.000,00", "$ 59.520.000,00"]);
    await expect(checkoutSummary.locator("dd")).toHaveText(["$ 111.600.000,00", "$ 89.280.000,00"]);
    await expectEditorialLedger(checkoutSummary);
    await expectAmountsOnOneLine(checkout.locator(".distributor-ledger__amount"));
    await checkout.screenshot({ path: testInfo.outputPath("checkout.png"), animations: "disabled" });
    expect(orderCalls).toEqual([]);
  });

  test("una cotización pendiente muestra un footer compacto en el carrito y conserva el detalle en checkout", async ({ page, isMobile }, testInfo) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 740 });
    const { orderCalls, quotes } = await mockDistributor(page);
    await seedCart(page, { productId: "eternal", qty: 2 }, { productId: "power balance", qty: 3 });
    await page.goto("/");
    const cart = await openCart(page);
    const footer = cart.locator(".cart-footer");
    const cartSummary = footer.getByRole("region", { name: "Subtotales del pedido" });
    await expect(cartSummary).toHaveAttribute("data-pricing-state", "partial");
    await expect(cartSummary.locator("dd")).toHaveText(["$ 744.000,00", "$ 595.200,00"]);
    await expect(footer).toContainText("Unidades en total: 5");
    await expect(footer.locator("h3, h4, .future-note, .distributor-pricing-summary__excluded")).toHaveCount(0);
    await expect(footer).not.toContainText(/productos cotizados|no es el total definitivo|no incluido en el subtotal|Power Balance × 3|precios y disponibilidad/i);
    await expect(footer.getByRole("button", { name: "Finalizar pedido" })).toBeInViewport({ ratio: .99 });
    await expect(footer.getByRole("button", { name: "Vaciar pedido" })).toBeInViewport({ ratio: .99 });
    await expect(footer).toHaveCSS("padding-top", "10px");
    await expect(footer).toHaveCSS("padding-bottom", "12px");
    await expect(cartSummary.locator(".distributor-ledger__net")).toHaveCSS("padding-top", "5px");
    await expectEditorialLedger(cartSummary);
    await expectAmountsOnOneLine(cartSummary.locator(".distributor-ledger__amount"));
    await expect(cart.locator(".cart-line").filter({ hasText: "Power Balance" })).toContainText("Precio pendiente");
    expect(quotes).toContainEqual({ productId: "power balance", qty: 3 });
    await cart.screenshot({ path: testInfo.outputPath("carrito-compacto.png"), animations: "disabled" });

    const checkout = await openCheckout(page, cart);
    const checkoutSummary = checkout.getByRole("region", { name: "Subtotal de productos cotizados" });
    await expect(checkoutSummary.locator("dd")).toHaveText(["$ 744.000,00", "$ 595.200,00"]);
    await expect(checkoutSummary).toContainText("Power Balance × 3");
    await expect(checkout.locator(".checkout-line").filter({ hasText: "Power Balance" })).toContainText("Precio pendiente");
    await expect(checkout.getByRole("region", { name: "Subtotales del pedido" })).toHaveCount(0);
    await expectAmountsOnOneLine(checkout.locator(".distributor-ledger__amount"));
    await checkout.screenshot({ path: testInfo.outputPath("checkout-parcial.png"), animations: "disabled" });
    expect(orderCalls).toEqual([]);
  });

  test("todas las cotizaciones pendientes se resuelven sin importes ni carga permanente", async ({ page }, testInfo) => {
    const { orderCalls } = await mockDistributor(page, { pendingProducts: new Set(["power balance", "eternal"]) });
    await seedCart(page, { productId: "power balance", qty: 2 }, { productId: "eternal", qty: 1 });
    await page.goto("/");
    const cart = await openCart(page);
    await expect(cart.getByText("Precio pendiente", { exact: true })).toHaveCount(2);
    await expect(cart.getByRole("region", { name: "Subtotales del pedido" }).locator("dd")).toHaveText(["Pendiente de confirmación", "Pendiente de confirmación"]);
    await expect(cart).not.toContainText(/\$|Consultando/);
    await cart.screenshot({ path: testInfo.outputPath("carrito-pendiente.png"), animations: "disabled" });
    const checkout = await openCheckout(page, cart);
    await expect(checkout.getByText("Precio pendiente", { exact: true })).toHaveCount(2);
    await expect(checkout.getByRole("region", { name: "Subtotales no disponibles" })).toContainText("Importe pendiente de confirmación");
    await expect(checkout).not.toContainText(/\$|Consultando/);
    await checkout.screenshot({ path: testInfo.outputPath("checkout-pendiente.png"), animations: "disabled" });
    expect(orderCalls).toEqual([]);
  });

  test("al cambiar cantidades conserva el importe de las otras líneas hasta que llega la nueva cotización", async ({ page }) => {
    let releaseQuote!: () => void;
    const delayedQuote = new Promise<void>(resolve => { releaseQuote = resolve; });
    const { orderCalls, quotes } = await mockDistributor(page, {
      beforeQuote: async ({ productId, qty }) => {
        if (productId === "eternal" && qty === 3) await delayedQuote;
      },
    });
    await seedCart(page, { productId: "eternal", qty: 2 }, { productId: "raptor+", qty: 1 });
    await page.goto("/");
    const cart = await openCart(page);
    const total = cart.locator('[data-pricing-state="full"] .distributor-ledger__net dd');
    await expect(total).toHaveText("$ 892.800,00");
    const line = cart.locator(".cart-line").filter({ hasText: "Eternal" });
    const checkout = page.getByRole("dialog", { name: "Finalizar pedido", exact: true });
    try {
      await line.getByRole("button", { name: "Agregar una unidad" }).click();
      await expect.poll(() => quotes).toContainEqual({ productId: "eternal", qty: 3 });
      await expect(line).toContainText("Consultando precio…");
      await expect(line).not.toContainText("595.200,00");
      await expect(total).toHaveCount(0);
      await expect(cart.locator('[data-pricing-state="partial"] .distributor-ledger__net dd')).toHaveText("$ 297.600,00");
      await openCheckout(page, cart);
      await expect(checkout).toContainText("Consultando precio…");
      await expect(checkout.locator('[data-pricing-state="partial"] .distributor-ledger__net dd')).toHaveText("$ 297.600,00");
    } finally {
      releaseQuote();
    }
    await expect(checkout.locator('[data-pricing-state="full"] .distributor-ledger__net dd')).toHaveText("$ 1.190.400,00");
    await expect(checkout).not.toContainText("Consultando");
    await expect(checkout.locator(".checkout-line .distributor-ledger__net dd")).toHaveText(["$ 892.800,00", "$ 297.600,00"]);
    expect(orderCalls).toEqual([]);
  });
});

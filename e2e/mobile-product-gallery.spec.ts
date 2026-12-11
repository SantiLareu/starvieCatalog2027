import { expect, test, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";

/**
 * Ficha mobile (prototipo aprobado design/mobile-product-gallery/01-photo-first-gallery.html):
 * miniaturas completas en una fila propia y visor oscuro a pantalla completa con GSAP.
 * Todo es local: no hay pedidos, cuentas ni correos.
 */

type Box = { x: number; y: number; width: number; height: number };
type Sample = { visible: boolean; rect: Box | null; backdrop: number | null; lifted: boolean; phase: string | null; src: string | null };

const PRODUCTS = [
  { category: "pala", id: "raptor+", page: 17 },
  { category: "paletero", id: "hard eva eternal", page: 29 },
  { category: "mochila", id: "black voltage", page: 36 },
  { category: "accesorio", id: "power balance", page: 38 },
] as const;

async function goToPage(page: Page, number: number) {
  await page.getByRole("button", { name: "Ir a una página" }).click();
  await page.locator("#page-number").fill(String(number));
  await page.locator(".page-picker button[type='submit']").click();
  await expect(page.getByTestId("page-indicator")).toContainText(String(number));
}

async function openSheet(page: Page, productId: string, pageNumber: number) {
  await page.goto("/");
  await expect(page.locator(".catalog-app")).toHaveClass(/cover-ready/);
  const skip = page.locator(".christmas-arrival__skip");
  if (await skip.count()) await skip.click({ timeout: 2_000 }).catch(() => undefined);
  await expect(page.locator(".christmas-arrival")).toHaveCount(0, { timeout: 15_000 });
  await goToPage(page, pageNumber);
  const control = page.locator(`[data-product-id="${productId}"]:visible`).first();
  await expect(control).toBeVisible();
  const sheet = page.locator(".product-modal[role='dialog']");
  await expect(async () => {
    await control.click();
    await expect(sheet).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 12_000 });
  await sheet.evaluate(async node => {
    const backdrop = node.closest(".modal-backdrop") ?? node;
    await Promise.all(backdrop.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => undefined)));
  });
  return sheet;
}

/**
 * Real finger pace (30 ms per move) and a still finger before lifting: without the
 * pause Chromium starts a fling, and a tap that stops a fling never becomes a click.
 */
async function touchPath(context: BrowserContext, page: Page, points: Array<Array<[number, number]>>) {
  const cdp = await context.newCDPSession(page);
  try {
    const [first, ...rest] = points;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: first.map(([x, y], id) => ({ id, x, y })) });
    for (const frame of rest) {
      await page.waitForTimeout(30);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: frame.map(([x, y], id) => ({ id, x, y })) });
    }
    await page.waitForTimeout(150);
    const last = points[points.length - 1];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: last.map(([x, y], id) => ({ id, x, y })) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

async function swipeOn(context: BrowserContext, page: Page, target: Locator, dx: number, dy = 0) {
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2 - dx / 2;
  const y = box.y + box.height / 2 - dy / 2;
  await touchPath(context, page, Array.from({ length: 9 }, (_, step) => [[x + dx * step / 8, y + dy * step / 8]]));
}

async function pinchOn(context: BrowserContext, page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await touchPath(context, page, Array.from({ length: 6 }, (_, step) => [[x - 30 - step * 12, y], [x + 30 + step * 12, y]]));
}

/** Records the flying photo and the viewer on every frame, from now until the viewer settles. */
async function startSampling(page: Page) {
  await page.evaluate(() => {
    const state = window as unknown as { __samples: Sample[]; __sampling: boolean };
    state.__samples = [];
    state.__sampling = true;
    const loop = () => {
      const root = document.querySelector(".product-lightbox");
      const fly = document.querySelector<HTMLImageElement>(".product-lightbox__fly");
      const backdrop = document.querySelector(".product-lightbox__backdrop");
      const visible = !!fly && !fly.hidden && getComputedStyle(fly).display !== "none";
      const rect = visible ? fly!.getBoundingClientRect() : null;
      state.__samples.push({
        visible,
        rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        backdrop: backdrop ? Number(getComputedStyle(backdrop).opacity) : null,
        lifted: document.querySelector(".product-image-hero")?.hasAttribute("data-lifted") ?? false,
        phase: root?.getAttribute("data-phase") ?? null,
        src: visible ? fly!.currentSrc || fly!.src : null,
      });
      if (state.__sampling) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

async function stopSampling(page: Page): Promise<Sample[]> {
  return page.evaluate(() => {
    const state = window as unknown as { __samples: Sample[]; __sampling: boolean };
    state.__sampling = false;
    return state.__samples;
  });
}

function distance(a: Box, b: Box) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height));
}

async function rect(locator: Locator): Promise<Box> {
  return locator.evaluate(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x, y, width, height };
  });
}

async function expectCompleteThumbnails(sheet: Locator) {
  const main = sheet.locator(".product-main-image");
  const rail = sheet.getByRole("group", { name: "Imágenes del producto" });
  await expect(rail).toBeVisible();
  const visual = await sheet.locator(".product-visual").evaluate(node => ({ scrollHeight: node.scrollHeight, clientHeight: node.clientHeight }));
  expect(visual.scrollHeight, "el bloque visual no recorta la fila").toBeLessThanOrEqual(visual.clientHeight + 1);
  const heroBox = await rect(main);
  const railBox = await rect(rail);
  expect(railBox.y, "la fila de miniaturas no se superpone a la foto").toBeGreaterThanOrEqual(heroBox.y + heroBox.height - 0.5);

  const thumbs = rail.getByRole("button", { name: /Ver imagen \d+/ });
  const count = await thumbs.count();
  expect(count).toBeGreaterThan(1);
  const geometry = await rail.evaluate(node => {
    const railRect = node.getBoundingClientRect();
    const buttons = [...node.querySelectorAll("button")];
    return {
      railTop: railRect.top,
      railBottom: railRect.bottom,
      overflowX: getComputedStyle(node).overflowX,
      scrollable: node.scrollWidth > node.clientWidth + 1,
      cells: buttons.map(button => {
        const box = button.getBoundingClientRect();
        const image = button.querySelector("img")!;
        const imageBox = image.getBoundingClientRect();
        const style = getComputedStyle(button);
        const inset = parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        return {
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
          width: box.width,
          height: box.height,
          fit: getComputedStyle(image).objectFit,
          inside: imageBox.left >= box.left + inset - 0.5 && imageBox.right <= box.right - inset + 0.5
            && imageBox.top >= box.top + inset - 0.5 && imageBox.bottom <= box.bottom - inset + 0.5,
        };
      }),
    };
  });
  const gutter = await sheet.locator(".product-details h2").evaluate(node => node.getBoundingClientRect().left);
  expect(Math.abs(geometry.cells[0].left - gutter), "la fila arranca en el margen del texto").toBeLessThanOrEqual(1);
  for (const [index, cell] of geometry.cells.entries()) {
    expect(cell.width, `miniatura ${index + 1}: celda de 60 px`).toBeCloseTo(60, 0);
    expect(cell.height, `miniatura ${index + 1}: celda de 60 px`).toBeCloseTo(60, 0);
    expect(cell.top, `miniatura ${index + 1}: no se recorta arriba`).toBeGreaterThanOrEqual(geometry.railTop);
    expect(cell.bottom, `miniatura ${index + 1}: no se recorta abajo`).toBeLessThanOrEqual(geometry.railBottom);
    expect(cell.fit).toBe("contain");
    expect(cell.inside, `miniatura ${index + 1}: la foto entra completa en su celda`).toBe(true);
    if (index > 0) expect(cell.left - geometry.cells[index - 1].right, "separación pareja de 8 px").toBeCloseTo(8, 0);
  }
  if (geometry.scrollable) expect(geometry.overflowX).toBe("auto");
  expect(Math.abs(heroBox.width - heroBox.height), "la foto principal es un cuadrado propio").toBeLessThanOrEqual(1);
  await expect(sheet.locator(".product-image-hero")).toHaveCount(1);
  return count;
}

test.describe("ficha mobile: miniaturas completas", () => {
  test.skip(({ isMobile }) => !isMobile, "Sólo teléfono vertical");
  for (const [width, height] of [[320, 568], [390, 844]] as const) {
    for (const product of PRODUCTS) {
      test(`${width}×${height} · ${product.category}: fila propia de miniaturas 60×60 completas, alineadas y separadas`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height });
        const sheet = await openSheet(page, product.id, product.page);
        const count = await expectCompleteThumbnails(sheet);
        const last = sheet.getByRole("button", { name: `Ver imagen ${count}` });
        await last.click();
        await expect(last).toHaveAttribute("aria-pressed", "true");
        await expect(last).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
        await sheet.screenshot({ path: testInfo.outputPath(`sheet-${product.category}-${width}.png`) });
      });
    }
  }

  test("diez imágenes: la fila se desplaza en horizontal sin achicar ni superponer celdas", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const tenImages = [
      "products/palas/RAPTOR/RAPTOR1.1.webp", "products/palas/RAPTOR/RAPTOR1.2.webp", "products/palas/RAPTOR/RAPTOR1.3.webp",
      "products/palas/RAPTOR/RAPTOR1.4.webp", "products/palas/RAPTOR/RAPTOR1.5.webp", "products/palas/RAPTOR/MANGO.webp",
      "products/palas/RAPTOR/ACCESORIO.webp", "products/palas/ETERNAL/ETERNAL1.1.webp", "products/palas/ETERNAL/ETERNAL1.2.webp",
      "products/palas/ETERNAL/ETERNAL1.3.webp",
    ];
    await page.route("**/products.json*", async route => {
      const response = await route.fetch();
      const catalog = await response.json();
      catalog.products = (catalog.products as Array<Record<string, unknown>>).map(item => item.id === "raptor+" ? { ...item, imagenes: tenImages } : item);
      await route.fulfill({ response, json: catalog });
    });
    const sheet = await openSheet(page, "raptor+", 17);
    expect(await expectCompleteThumbnails(sheet)).toBe(10);
    const rail = sheet.getByRole("group", { name: "Imágenes del producto" });
    expect(await rail.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true);
    await sheet.getByRole("button", { name: "Ver imagen 10" }).click();
    await expect.poll(() => rail.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
    await expect(sheet.getByRole("button", { name: "Ver imagen 10" })).toBeInViewport({ ratio: 1 });
    await expect(sheet.getByRole("button", { name: "Ampliar Raptor+, imagen 10 de 10" })).toBeVisible();
  });
});

test.describe("ficha mobile: visor a pantalla completa", () => {
  test.skip(({ isMobile }) => !isMobile, "Sólo teléfono vertical");

  test("390×844: la foto sale de su recuadro con GSAP, el visor permite deslizar, pellizcar y zoom, y vuelve a la ficha con la misma foto y cantidad", async ({ page, context }, testInfo) => {
    const external: string[] = [];
    page.on("request", request => { if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(request.url()) && !request.url().startsWith("data:")) external.push(request.url()); });
    await page.setViewportSize({ width: 390, height: 844 });
    const sheet = await openSheet(page, "raptor+", 17);
    const indicator = await page.getByTestId("page-indicator").textContent();
    await sheet.getByRole("button", { name: "Agregar una unidad" }).click();
    await sheet.getByRole("button", { name: "Agregar una unidad" }).click();
    await sheet.getByRole("button", { name: "Ver imagen 2" }).click();
    const hero = sheet.getByRole("button", { name: "Ampliar Raptor+, imagen 2 de 4" });
    await expect(hero).toHaveAttribute("aria-haspopup", "dialog");
    await expect(sheet.getByRole("button", { name: "Acercar imagen" })).toHaveCount(0);
    await expect.poll(() => hero.locator("img.product-gallery-image:not(.is-retained)").evaluate(node => (node as HTMLImageElement).complete && !node.classList.contains("is-pending"))).toBe(true);
    const heroBox = await rect(hero);
    const heroSrc = await hero.locator("img.product-gallery-image:not(.is-retained)").evaluate(node => (node as HTMLImageElement).currentSrc);

    await startSampling(page);
    await hero.tap();
    const viewer = page.getByRole("dialog", { name: "Visor de imágenes: Raptor+" });
    await expect(viewer).toHaveAttribute("data-phase", "open");
    await page.waitForTimeout(300);
    const opening = await stopSampling(page);
    const frame = await rect(viewer.locator(".product-lightbox__slide.is-current .product-lightbox__frame"));
    const flying = opening.filter(sample => sample.visible);
    expect(flying.length, "la apertura es una animación de varios cuadros").toBeGreaterThanOrEqual(6);
    expect(new Set(flying.map(sample => JSON.stringify(sample.rect))).size).toBeGreaterThanOrEqual(4);
    expect(distance(flying[0].rect!, heroBox), "arranca en el recuadro de la foto").toBeLessThan(distance(flying[0].rect!, frame));
    expect(distance(flying.at(-1)!.rect!, frame), "termina en la foto ajustada del visor").toBeLessThanOrEqual(3);
    expect(flying.every(sample => sample.lifted), "el recuadro queda vacío mientras la foto viaja").toBe(true);
    expect(flying.every(sample => sample.src === heroSrc), "vuela la misma foto seleccionada").toBe(true);
    const backdrops = opening.map(sample => sample.backdrop).filter((value): value is number => value != null);
    expect(Math.min(...backdrops)).toBeLessThan(0.5);
    expect(backdrops.at(-1)).toBe(1);

    await expect(viewer).toHaveText(/02 \/ 04/);
    await expect(viewer.getByRole("button", { name: "Cerrar visor" })).toBeFocused();
    await expect(viewer).not.toContainText(/\$|Precio|Agregar al pedido|Con stock|SKU|Cantidad/);
    const background = await viewer.locator(".product-lightbox__backdrop").evaluate(node => getComputedStyle(node).backgroundColor);
    expect(Math.max(...(background.match(/\d+/g) ?? []).slice(0, 3).map(Number))).toBeLessThan(16);
    for (const name of ["Imagen anterior", "Imagen siguiente", "Alejar imagen", "Restablecer zoom", "Acercar imagen", "Cerrar visor"]) {
      await expect(viewer.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    }
    await expect(sheet).toHaveAttribute("inert", "");
    await expect(hero).toHaveAttribute("data-lifted", "");
    await page.screenshot({ path: testInfo.outputPath("viewer-open-390.png") });

    const stage = viewer.locator(".product-lightbox__stage");
    await swipeOn(context, page, stage, -140);
    await expect(viewer).toHaveText(/03 \/ 04/);
    await swipeOn(context, page, stage, 140);
    await expect(viewer).toHaveText(/02 \/ 04/);
    await swipeOn(context, page, stage, -30);
    await expect(viewer).toHaveText(/02 \/ 04/);
    await expect(stage).toHaveAttribute("data-zoom", "1.00");

    await pinchOn(context, page, stage);
    await expect.poll(async () => Number(await stage.getAttribute("data-zoom"))).toBeGreaterThan(1.5);
    await expect(viewer).toHaveText(/02 \/ 04/);
    const image = viewer.locator(".product-lightbox__slide.is-current img");
    const zoomed = await image.evaluate(node => getComputedStyle(node).transform);
    await swipeOn(context, page, stage, -120, 40);
    await expect.poll(() => image.evaluate(node => getComputedStyle(node).transform)).not.toBe(zoomed);
    await expect(viewer).toHaveText(/02 \/ 04/);
    await viewer.getByRole("button", { name: "Restablecer zoom" }).tap();
    await expect(stage).toHaveAttribute("data-zoom", "1.00");
    await viewer.getByRole("button", { name: "Acercar imagen" }).tap();
    await expect(stage).toHaveAttribute("data-zoom", "1.50");
    await viewer.getByRole("button", { name: "Restablecer zoom" }).tap();
    const stageBox = await rect(stage);
    await page.touchscreen.tap(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
    await page.touchscreen.tap(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
    await expect(stage).toHaveAttribute("data-zoom", "2.00");
    await expect(viewer).toBeVisible();
    await viewer.getByRole("button", { name: "Restablecer zoom" }).tap();
    await viewer.getByRole("button", { name: "Imagen siguiente" }).tap();
    await expect(viewer).toHaveText(/03 \/ 04/);
    await expect(page.getByTestId("page-indicator")).toHaveText(indicator!);

    await page.waitForTimeout(400);
    const closingFrame = await rect(viewer.locator(".product-lightbox__slide.is-current .product-lightbox__frame"));
    await startSampling(page);
    await viewer.getByRole("button", { name: "Cerrar visor" }).tap();
    await expect(viewer).toHaveCount(0);
    const closing = (await stopSampling(page)).filter(sample => sample.visible);
    expect(closing.length, "el cierre también es animado").toBeGreaterThanOrEqual(4);
    expect(distance(closing[0].rect!, closingFrame)).toBeLessThan(distance(closing[0].rect!, heroBox));
    expect(distance(closing.at(-1)!.rect!, heroBox), "vuelve al recuadro de la ficha").toBeLessThanOrEqual(3);

    const returned = sheet.getByRole("button", { name: "Ampliar Raptor+, imagen 3 de 4" });
    await expect(returned).toBeFocused();
    await expect(returned).not.toHaveAttribute("data-lifted", "");
    await expect(sheet).not.toHaveAttribute("inert", "");
    await expect(sheet.getByRole("button", { name: "Ver imagen 3" })).toHaveAttribute("aria-pressed", "true");
    await expect(sheet.getByRole("group", { name: "Cantidad" })).toContainText("3");
    await expect(page.getByTestId("page-indicator")).toHaveText(indicator!);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(external).toEqual([]);
  });

  test("320×568 con movimiento reducido: corte directo, sin viaje, mismo estado final y Escape vuelve a la ficha", async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 568 });
    const sheet = await openSheet(page, "hard eva eternal", 29);
    const hero = sheet.locator(".product-image-hero");
    await startSampling(page);
    await hero.tap();
    const viewer = page.getByRole("dialog", { name: /Visor de imágenes/ });
    await expect(viewer).toHaveAttribute("data-phase", "open");
    await expect(viewer).toHaveText(/01 \/ 05/);
    await expect(viewer.getByRole("button", { name: "Cerrar visor" })).toBeFocused();
    for (const name of ["Imagen siguiente", "Acercar imagen", "Cerrar visor"]) await expect(viewer.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath("viewer-open-320-reduced.png") });
    await viewer.getByRole("button", { name: "Imagen siguiente" }).tap();
    await expect(viewer).toHaveText(/02 \/ 05/);
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    const samples = await stopSampling(page);
    expect(samples.filter(sample => sample.visible), "sin foto viajando").toEqual([]);
    expect(samples.filter(sample => sample.phase === "opening" || sample.phase === "closing")).toEqual([]);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Ver imagen 2" })).toHaveAttribute("aria-pressed", "true");
    await expect(hero).toBeFocused();
  });

  test("en la ficha: deslizar la foto cambia de imagen, el scroll vertical sigue libre y ninguno abre el visor", async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const sheet = await openSheet(page, "black voltage", 36);
    const hero = sheet.locator(".product-image-hero");
    expect(await sheet.evaluate(node => node.scrollHeight > node.clientHeight + 40)).toBe(true);
    await swipeOn(context, page, hero, -120);
    await expect(hero).toHaveAccessibleName(/imagen 2 de 5/);
    await swipeOn(context, page, hero, 120);
    await expect(hero).toHaveAccessibleName(/imagen 1 de 5/);
    await pinchOn(context, page, hero);
    await swipeOn(context, page, hero, 0, -220);
    await expect.poll(() => sheet.evaluate(node => node.scrollTop)).toBeGreaterThan(20);
    await expect(hero).toHaveAccessibleName(/imagen 1 de 5/);
    await expect(page.locator(".product-lightbox")).toHaveCount(0);
    await expect(page.getByTestId("page-indicator")).toContainText("36");
  });

  test("Escape durante la apertura y giro a horizontal con el visor abierto dejan la ficha limpia", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const sheet = await openSheet(page, "power balance", 38);
    const hero = sheet.locator(".product-image-hero");
    await hero.tap();
    await page.keyboard.press("Escape");
    await expect(page.locator(".product-lightbox")).toHaveCount(0);
    await expect(hero).not.toHaveAttribute("data-lifted", "");
    await expect(sheet).not.toHaveAttribute("inert", "");
    await expect(hero).toBeFocused();
    await expect(sheet).toBeVisible();

    await hero.tap();
    const viewer = page.getByRole("dialog", { name: /Visor de imágenes/ });
    await expect(viewer).toHaveAttribute("data-phase", "open");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator(".product-lightbox")).toHaveCount(0);
    await expect(sheet).not.toHaveAttribute("inert", "");
    await expect(sheet.locator("[data-lifted]")).toHaveCount(0);
    await expect(sheet.getByRole("group", { name: "Visor ampliable de la imagen del producto" })).toBeVisible();
  });

  test("un dedo apoyado en la foto durante el giro no la bloquea: al volver a vertical, el siguiente toque abre el visor", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const sheet = await openSheet(page, "black voltage", 36);
    const hero = sheet.locator(".product-image-hero");
    const box = (await hero.boundingBox())!;
    const finger = { id: 0, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const cdp = await context.newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [finger] });
      await page.setViewportSize({ width: 844, height: 390 });
      await expect(hero).toHaveCount(0);
      // The finger lifts over the landscape sheet (not the backdrop), so the unmounted photo never sees its pointerup.
      expect(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest(".product-modal")), [finger.x, finger.y])).toBe(true);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(hero).toHaveAccessibleName(/imagen 1 de 5/);
    await hero.tap();
    await expect(page.getByRole("dialog", { name: /Visor de imágenes/ })).toHaveAttribute("data-phase", "open");
    await expect(page.locator(".product-modal[role='dialog']")).toHaveAttribute("inert", "");
  });

  test("si GSAP no carga, el visor abre y cierra con corte directo", async ({ page }) => {
    await page.route(/\/gsap(\.js)?(\?|$)|\/gsap\/|deps\/gsap/, route => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });
    const sheet = await openSheet(page, "power balance", 38);
    const hero = sheet.locator(".product-image-hero");
    await hero.tap();
    const viewer = page.getByRole("dialog", { name: /Visor de imágenes/ });
    await expect(viewer).toHaveAttribute("data-phase", "open");
    await expect(viewer.getByRole("button", { name: "Cerrar visor" })).toBeFocused();
    await expect(viewer.locator(".product-lightbox__fly")).toBeHidden();
    await viewer.getByRole("button", { name: "Cerrar visor" }).tap();
    await expect(page.locator(".product-lightbox")).toHaveCount(0);
    await expect(sheet).not.toHaveAttribute("inert", "");
    await expect(sheet.locator("[data-lifted]")).toHaveCount(0);
    await expect(hero).toBeFocused();
  });

  test("si GSAP queda colgado, cerrar no lo espera, el visor abre con corte directo y un GSAP tardío no anima ni reabre nada", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const gsapRequest = /\/gsap(\.js)?(\?|$)|\/gsap\/|deps\/gsap/;
    const held: Route[] = [];
    let released = false;
    await page.route(gsapRequest, route => (released ? route.continue() : void held.push(route)));
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      const sheet = await openSheet(page, "raptor+", 17);
      await expect.poll(() => held.length, { message: "la carga de GSAP quedó colgada" }).toBeGreaterThan(0);
      const hero = sheet.locator(".product-image-hero");
      const viewer = page.getByRole("dialog", { name: "Visor de imágenes: Raptor+" });
      const stage = viewer.locator(".product-lightbox__stage");
      const expectSheetBack = async () => {
        await expect(page.locator(".product-lightbox"), "cierra al instante").toHaveCount(0, { timeout: 1_000 });
        await expect(sheet).not.toHaveAttribute("inert", "");
        await expect(sheet.locator("[data-lifted]")).toHaveCount(0);
        await expect(hero).toBeFocused();
      };
      for (const dismiss of [() => page.keyboard.press("Escape"), () => viewer.getByRole("button", { name: "Cerrar visor" }).tap()]) {
        await hero.tap();
        await expect(viewer).toHaveAttribute("data-phase", "opening");
        await dismiss();
        await expectSheetBack();
      }

      await hero.tap();
      await expect(viewer, "pasado el límite de espera abre sin animación").toHaveAttribute("data-phase", "open", { timeout: 2_000 });
      await expect(viewer.getByRole("button", { name: "Cerrar visor" })).toBeFocused();
      await expect(sheet).toHaveAttribute("inert", "");
      await viewer.getByRole("button", { name: "Imagen siguiente" }).tap();
      await expect(viewer).toHaveText(/02 \/ 04/);
      await viewer.getByRole("button", { name: "Acercar imagen" }).tap();
      await expect(stage).toHaveAttribute("data-zoom", "1.50");

      await startSampling(page);
      const late = page.waitForResponse(gsapRequest);
      released = true;
      await Promise.all(held.splice(0).map(route => route.continue().catch(() => undefined)));
      await late;
      await page.waitForTimeout(500);
      const samples = await stopSampling(page);
      expect(samples.filter(sample => sample.visible || sample.lifted || sample.phase !== "open"), "GSAP tardío no anima ni reabre").toEqual([]);
      await expect(page.locator(".product-lightbox")).toHaveCount(1);
      await expect(stage).toHaveAttribute("data-zoom", "1.50");
      await expect(viewer).toHaveText(/02 \/ 04/);
      await viewer.getByRole("button", { name: "Cerrar visor" }).tap();
      await expectSheetBack();
      await expect(sheet.getByRole("button", { name: "Ver imagen 2" })).toHaveAttribute("aria-pressed", "true");
      expect(errors).toEqual([]);
    } finally {
      released = true;
      await Promise.all(held.splice(0).map(route => route.abort().catch(() => undefined)));
    }
  });
});

/** Holds every published original (`/products/...`) until `release()`, recording what the page asked for. */
async function holdOriginals(page: Page, respond: "continue" | "missing" = "continue") {
  const requested: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname.startsWith("/products/"), async route => {
    requested.push(decodeURIComponent(new URL(route.request().url()).pathname));
    await gate;
    if (respond === "missing") await route.fulfill({ status: 404, body: "Missing original" }).catch(() => undefined);
    else await route.continue().catch(() => undefined);
  });
  return { requested, release };
}

async function shownImage(image: Locator) {
  return image.evaluate(node => {
    const img = node as HTMLImageElement;
    return { path: decodeURIComponent(new URL(img.currentSrc || img.src).pathname), ready: img.complete && img.naturalWidth > 0, alt: img.alt };
  });
}

/** Laplacian variance of the centre of the stage, at device pixels: higher means more visible detail. */
async function detail(page: Page, stage: Locator) {
  const box = await rect(stage);
  const shot = await page.screenshot({
    clip: { x: box.x + box.width / 4, y: box.y + box.height / 4, width: box.width / 2, height: box.height / 2 },
    scale: "device",
    animations: "disabled",
  });
  return page.evaluate(async png => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const lum = (i: number) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    let sum = 0;
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      const edge = 4 * lum(i) - lum(i - 4) - lum(i + 4) - lum(i - width * 4) - lum(i + width * 4);
      sum += edge * edge;
    }
    return sum / ((width - 2) * (height - 2));
  }, shot.toString("base64"));
}

const ZOOM_LEVELS = ["1.00", "1.50", "2.00", "4.00"] as const;

/** Detail of the current photo at 1×, 1.5×, 2× and 4× (zoom buttons, centred), back at 1× afterwards. */
async function detailByZoom(page: Page, viewer: Locator) {
  const stage = viewer.locator(".product-lightbox__stage");
  const zoomIn = viewer.getByRole("button", { name: "Acercar imagen" });
  const levels: Record<string, number> = {};
  await expect(stage).toHaveAttribute("data-zoom", "1.00");
  for (const level of ZOOM_LEVELS) {
    while (Number(await stage.getAttribute("data-zoom")) < Number(level)) {
      const before = await stage.getAttribute("data-zoom");
      await zoomIn.tap();
      await expect(stage).not.toHaveAttribute("data-zoom", before!);
    }
    await expect(stage).toHaveAttribute("data-zoom", level);
    levels[level] = await detail(page, stage);
  }
  await viewer.getByRole("button", { name: "Restablecer zoom" }).tap();
  await expect(stage).toHaveAttribute("data-zoom", "1.00");
  return levels;
}

test.describe("ficha mobile: nitidez del visor", () => {
  test.skip(({ isMobile }) => !isMobile, "Sólo teléfono vertical");

  test("390×844: abrir el visor carga bajo demanda sólo el original de la foto elegida, mantiene la optimizada hasta que esté lista y no vuelve a degradarla", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const originals = await holdOriginals(page);
    const sheet = await openSheet(page, "raptor+", 17);
    await sheet.getByRole("button", { name: "Ver imagen 2" }).click();
    const hero = sheet.getByRole("button", { name: "Ampliar Raptor+, imagen 2 de 4" });
    const heroImage = hero.locator("img.product-gallery-image:not(.is-retained)");
    await expect.poll(async () => (await shownImage(heroImage)).ready).toBe(true);
    expect((await shownImage(heroImage)).path, "la ficha usa la foto optimizada").toMatch(/^\/catalog\/product-images\/.+-(768|1280)\.webp$/);
    await expect.poll(() => sheet.locator(".gallery-thumbs img").evaluateAll(images => images.every(img => (img as HTMLImageElement).complete
      && new URL((img as HTMLImageElement).currentSrc).pathname.endsWith("-160.webp")))).toBe(true);
    await page.waitForTimeout(300);
    expect(originals.requested, "ningún original antes de abrir el visor").toEqual([]);

    await hero.tap();
    const viewer = page.getByRole("dialog", { name: "Visor de imágenes: Raptor+" });
    await expect(viewer).toHaveAttribute("data-phase", "open");
    await expect.poll(() => originals.requested.length, { message: "abrir el visor pide el original de la foto elegida" }).toBe(1);
    const [selectedOriginal] = originals.requested;
    expect(selectedOriginal).toMatch(/^\/products\/.+\.webp$/);

    const image = viewer.locator(".product-lightbox__slide.is-current img");
    const stage = viewer.locator(".product-lightbox__stage");
    // While the original travels, the optimized photo stays complete and visible, at every zoom.
    const optimized = await detailByZoom(page, viewer);
    const waiting = await shownImage(image);
    expect(waiting.ready, "la foto optimizada sigue completa mientras llega el original").toBe(true);
    expect(waiting.path).toMatch(/^\/catalog\/product-images\/.+-(768|1280)\.webp$/);
    expect(waiting.alt).toBe("Raptor+, imagen 2 de 4");
    await viewer.getByRole("button", { name: "Acercar imagen" }).tap();
    await expect(stage).toHaveAttribute("data-zoom", "1.50");
    expect(await shownImage(image), "acercar no cambia a una imagen sin cargar").toEqual(waiting);
    await page.waitForTimeout(500);
    expect(originals.requested, "ni las fotos vecinas ni otros tamaños").toEqual([selectedOriginal]);

    originals.release();
    await expect.poll(() => shownImage(image), { timeout: 20_000 }).toEqual({ path: selectedOriginal, ready: true, alt: "Raptor+, imagen 2 de 4" });
    await expect(stage).toHaveAttribute("data-zoom", "1.50");
    await viewer.getByRole("button", { name: "Restablecer zoom" }).tap();
    await expect(stage).toHaveAttribute("data-zoom", "1.00");
    expect((await shownImage(image)).path, "restablecer no vuelve a la foto optimizada").toBe(selectedOriginal);

    const original = await detailByZoom(page, viewer);
    expect((await shownImage(image)).path, "el zoom conserva el original").toBe(selectedOriginal);
    console.log(`LIGHTBOX DETAIL ${testInfo.project.name}: ${JSON.stringify({ selectedOriginal, optimized, original })}`);
    // At 1× both fill the screen; the sharpened 1280 px derivative and the browser-downscaled original
    // measure within run-to-run noise (~7 %), so this only guards against a blank or upscaled frame.
    expect(original["1.00"], "1×: no pierde detalle").toBeGreaterThanOrEqual(optimized["1.00"] * 0.85);
    for (const level of ["1.50", "2.00", "4.00"] as const) {
      expect(original[level], `${level}×: el original muestra más detalle que la versión optimizada ampliada`).toBeGreaterThan(optimized[level] * 1.25);
    }
    await page.screenshot({ path: testInfo.outputPath("viewer-original-1x.png") });
    expect(originals.requested, "un único original, sin vecinas").toEqual([selectedOriginal]);

    // Changing photo promotes only the newly selected one; the ready photo stays sharp when it returns.
    await viewer.getByRole("button", { name: "Imagen siguiente" }).tap();
    await expect(viewer).toHaveText(/03 \/ 04/);
    await expect.poll(() => originals.requested.length).toBe(2);
    const nextOriginal = originals.requested[1];
    expect(nextOriginal).not.toBe(selectedOriginal);
    await expect.poll(() => shownImage(image), { timeout: 20_000 }).toEqual({ path: nextOriginal, ready: true, alt: "Raptor+, imagen 3 de 4" });
    await viewer.getByRole("button", { name: "Imagen anterior" }).tap();
    await expect(viewer).toHaveText(/02 \/ 04/);
    expect(await shownImage(image)).toEqual({ path: selectedOriginal, ready: true, alt: "Raptor+, imagen 2 de 4" });
    await page.waitForTimeout(500);
    expect(originals.requested).toEqual([selectedOriginal, nextOriginal]);

    await viewer.getByRole("button", { name: "Cerrar visor" }).tap();
    await expect(viewer).toHaveCount(0);
    await expect(hero).toBeFocused();
    expect((await shownImage(heroImage)).path, "la ficha sigue con su foto optimizada").toMatch(/^\/catalog\/product-images\/.+-(768|1280)\.webp$/);
  });

  test("cambiar de foto mientras llega el original no muestra la anterior ni salta de foto", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const originals = await holdOriginals(page);
    const sheet = await openSheet(page, "raptor+", 17);
    await sheet.getByRole("button", { name: "Ver imagen 2" }).click();
    await sheet.getByRole("button", { name: "Ampliar Raptor+, imagen 2 de 4" }).tap();
    const viewer = page.getByRole("dialog", { name: "Visor de imágenes: Raptor+" });
    await expect(viewer).toHaveAttribute("data-phase", "open");
    await expect.poll(() => originals.requested.length).toBe(1);
    const [first] = originals.requested;
    await viewer.getByRole("button", { name: "Imagen siguiente" }).tap();
    await expect(viewer).toHaveText(/03 \/ 04/);
    await expect.poll(() => originals.requested.length).toBe(2);
    const [, second] = originals.requested;
    originals.release();
    const image = viewer.locator(".product-lightbox__slide.is-current img");
    await expect.poll(() => shownImage(image), { timeout: 20_000 }).toEqual({ path: second, ready: true, alt: "Raptor+, imagen 3 de 4" });
    await page.waitForTimeout(500);
    expect((await shownImage(image)).path).not.toBe(first);
    await expect(viewer).toHaveText(/03 \/ 04/);
    expect(originals.requested).toEqual([first, second]);
  });

  test("si el original falla, la foto optimizada sigue visible, el zoom funciona y la foto no se salta", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width: 390, height: 844 });
    const originals = await holdOriginals(page, "missing");
    originals.release();
    const sheet = await openSheet(page, "raptor+", 17);
    await sheet.getByRole("button", { name: "Ver imagen 2" }).click();
    const hero = sheet.getByRole("button", { name: "Ampliar Raptor+, imagen 2 de 4" });
    await hero.tap();
    const viewer = page.getByRole("dialog", { name: "Visor de imágenes: Raptor+" });
    await expect(viewer).toHaveAttribute("data-phase", "open");
    await expect.poll(() => originals.requested.length).toBe(1);
    await page.waitForTimeout(500);
    const image = viewer.locator(".product-lightbox__slide.is-current img");
    const fallback = await shownImage(image);
    expect(fallback).toEqual({ path: expect.stringMatching(/^\/catalog\/product-images\/.+-(768|1280)\.webp$/), ready: true, alt: "Raptor+, imagen 2 de 4" });
    await viewer.getByRole("button", { name: "Acercar imagen" }).tap();
    await expect(viewer.locator(".product-lightbox__stage")).toHaveAttribute("data-zoom", "1.50");
    await expect.poll(() => shownImage(image)).toEqual(fallback);
    await expect(viewer).toHaveText(/02 \/ 04/);
    await viewer.getByRole("button", { name: "Cerrar visor" }).tap();
    await expect(viewer).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: /Ver imagen \d+/ })).toHaveCount(4);
    await expect(hero).toBeFocused();
    expect(errors).toEqual([]);
  });
});

test("desktop conserva la ficha original: sin Ampliar ni visor, el clic hace zoom y las miniaturas no cambian", async ({ page, isMobile }) => {
  test.skip(isMobile, "Preservación de escritorio");
  await page.setViewportSize({ width: 1440, height: 900 });
  const sheet = await openSheet(page, "raptor+", 17);
  await expect(sheet.locator(".product-image-hero, .product-hero-chip")).toHaveCount(0);
  const viewport = sheet.getByRole("group", { name: "Visor ampliable de la imagen del producto" });
  await viewport.click();
  await expect(viewport).toHaveAttribute("data-zoom", "2.00");
  await expect(page.locator(".product-lightbox")).toHaveCount(0);
  const thumb = await rect(sheet.getByRole("button", { name: "Ver imagen 1" }));
  expect([Math.round(thumb.width), Math.round(thumb.height)]).toEqual([52, 64]);
  await expect(sheet.getByRole("group", { name: "Controles de zoom" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Imagen siguiente" })).toBeEnabled();
});

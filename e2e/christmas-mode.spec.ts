import { expect, test, type Page } from "@playwright/test";

const subtitle = "Que este sea tu último año sin una StarVie";

/** Geometry and type of the native catalogue, read through the rendered DOM only. */
function nativeLayout(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height].map(value => Math.round(value));
    };
    const sign = document.querySelector(".desktop-stage-presale");
    const spans = sign ? [...sign.querySelectorAll(":scope > span")] : [];
    const shade = document.querySelector(".mobile-court-scene--cover");
    const wall = document.querySelector(".mobile-court-scene--cover .mobile-court-scene__wall-logo");
    // Native title text only: Christmas decoration mounted inside it is excluded.
    const title = document.querySelector(".mobile-portrait-cover__title")?.cloneNode(true) as Element | undefined;
    title?.querySelectorAll("[class^='christmas-']").forEach(node => node.remove());
    const presale = document.querySelector(".mobile-portrait-cover__presale");
    const presaleStyle = presale && getComputedStyle(presale);
    const firstLetter = (selector: string) => {
      const text = [...(document.querySelector(selector)?.childNodes ?? [])].find(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim());
      if (!text) return null;
      const range = document.createRange();
      const offset = text.textContent!.indexOf("P");
      range.setStart(text, offset);
      range.setEnd(text, offset + 1);
      const { x, y, width, height } = range.getBoundingClientRect();
      return [x, y, width, height].map(value => Math.round(value));
    };
    return {
      leaf: box('.catalog-leaf[data-book-index="0"]'),
      image: box('img[data-catalog-page="1"]'),
      sign: box(".desktop-stage-presale"),
      signStyle: sign && getComputedStyle(sign).fontSize,
      spans: spans.map(span => {
        const style = getComputedStyle(span);
        const { x, y, width, height } = span.getBoundingClientRect();
        return [span.textContent, ...[x, y, width, height].map(Math.round), style.fontSize, style.letterSpacing, style.filter, style.webkitTextStroke,
          style.fontFamily, style.fontStyle, style.fontWeight, style.color, style.webkitTextFillColor];
      }),
      signP: firstLetter(".desktop-stage-presale > span:first-child"),
      wallLogo: box(".desktop-stage-background__wall-logo"),
      stageLight: getComputedStyle(document.querySelector(".desktop-stage-background") ?? document.body, "::after").backgroundImage,
      mobileCover: document.querySelector(".mobile-portrait-cover")?.className ?? null,
      mobileTitle: title?.textContent ?? null,
      mobilePresale: presaleStyle && [box(".mobile-portrait-cover__presale"), presaleStyle.fontFamily, presaleStyle.fontSize, presaleStyle.fontStyle,
        presaleStyle.fontWeight, presaleStyle.letterSpacing, presaleStyle.color, presaleStyle.backgroundImage, firstLetter(".mobile-portrait-cover__presale")],
      mobileTitleBox: box(".mobile-portrait-cover__title"),
      mobileFooterBox: box(".mobile-portrait-cover footer"),
      mobileShade: shade ? getComputedStyle(shade).getPropertyValue("--court-shade") : null,
      mobileWall: wall ? getComputedStyle(wall).display : null,
    };
  });
}

async function openCover(page: Page, christmas: "0" | "1") {
  await page.goto(`/?christmas=${christmas}`);
  await expect(page.locator(".catalog-app")).toHaveClass(/cover-ready/);
  await expect(page.locator('.catalog-leaf[data-book-index="0"]')).toBeVisible();
}

const edgeLayer = (element: Element) => {
  const style = getComputedStyle(element, "::after");
  return { content: style.content, pointerEvents: style.pointerEvents, position: style.position };
};

test("Christmas Mode decorates the native desktop cover, sign and logo flight without moving them", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop stage only");
  await page.addInitScript(() => {
    const flights: string[] = [];
    (window as unknown as { __logoFlights: string[] }).__logoFlights = flights;
    new MutationObserver(records => {
      for (const record of records) {
        const value = (record.target as HTMLElement).dataset.desktopLogoFlight;
        if (value && flights.at(-1) !== value) flights.push(value);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-desktop-logo-flight"] });
  });
  const app = page.locator(".catalog-app");
  const next = page.getByRole("button", { name: "Página siguiente", exact: true });
  const wall = page.locator(".desktop-stage-background");

  await openCover(page, "0");
  const stock = await nativeLayout(page);
  await next.click();
  await expect(wall).toHaveAttribute("data-logo-state", "wall");
  const stockFlights = await page.evaluate(() => (window as unknown as { __logoFlights: string[] }).__logoFlights);
  const stockInterior = await page.locator(".catalog-leaf").evaluateAll(leaves => leaves.map(leaf => {
    const { x, y, width, height } = leaf.getBoundingClientRect();
    return [x, y, width, height].map(Math.round);
  }));

  await openCover(page, "1");
  await expect(app).toHaveAttribute("data-christmas-mode", "true");
  expect(await nativeLayout(page)).toEqual(stock);
  const sign = page.locator(".desktop-stage-presale");
  await expect(sign).toBeVisible();
  await expect(sign.locator(":scope > span")).toHaveText(["PREVENTA", "EXCLUSIVA"]);
  await expect(sign.locator(".christmas-presale-hat")).toBeVisible();
  const line = sign.locator(".christmas-presale-subtitle");
  await expect(line).toHaveText(subtitle);
  await expect(line).toBeVisible();
  await expect(line).toHaveCSS("position", "absolute");
  await expect(line.locator("b")).toHaveText("StarVie");
  expect(await line.evaluate(element => Math.round(element.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(element).lineHeight)))).toBe(2);
  await expect(page.locator(".christmas-cover-art, .christmas-stage-sign, .christmas-mobile-brand")).toHaveCount(0);

  // One low, cover-only margin asset; every decoration ignores input.
  const leaf = page.locator('.catalog-leaf[data-book-index="0"]');
  const edge = page.locator(".christmas-cover-edge");
  await expect(edge).toBeVisible();
  for (const surface of [edge, page.locator(".christmas-stage-decor"), page.locator(".christmas-stage-snow")]) {
    await expect(surface).toHaveCSS("pointer-events", "none");
  }
  const [leafBox, edgeBox] = [await leaf.boundingBox(), await edge.boundingBox()];
  expect(edgeBox!.height).toBeLessThanOrEqual(leafBox!.height * 0.3);
  expect(Math.abs(edgeBox!.y + edgeBox!.height - (leafBox!.y + leafBox!.height))).toBeLessThanOrEqual(2);
  // The native desktop cover top stays clean: no border snow on the P1 leaf.
  expect(await leaf.evaluate(edgeLayer)).toMatchObject({ content: "none", pointerEvents: "none" });
  // Floor snow lives only in the two outer corners of the court.
  const viewport = page.viewportSize()!;
  const floor = await page.locator(".christmas-stage-decor > *").evaluateAll(pieces => pieces.map(piece => {
    const { left, right } = piece.getBoundingClientRect();
    return [Math.round(left), Math.round(right)];
  }));
  expect(floor).toHaveLength(2);
  expect(floor[0][0]).toBe(0);
  expect(floor[1][1]).toBe(viewport.width);
  for (const [left, right] of floor) expect(right - left).toBeLessThanOrEqual(viewport.width * 0.3);

  // The snowfall survives page turns, and the logo flight replays as in stock.
  const snow = page.locator(".christmas-stage-snow");
  const original = await snow.elementHandle();
  await next.click();
  await expect(app).not.toHaveClass(/cover-active/);
  await expect(wall).toHaveAttribute("data-logo-state", "wall");
  expect(await page.evaluate(() => (window as unknown as { __logoFlights: string[] }).__logoFlights)).toEqual(stockFlights);
  expect(await page.locator(".catalog-leaf").evaluateAll(leaves => leaves.map(leaf => {
    const { x, y, width, height } = leaf.getBoundingClientRect();
    return [x, y, width, height].map(Math.round);
  }))).toEqual(stockInterior);
  const interiorLayers = await page.locator(".catalog-leaf:visible").evaluateAll(leaves => leaves.map(leaf => {
    const style = getComputedStyle(leaf, "::after");
    return [style.content !== "none", style.pointerEvents];
  }));
  expect(interiorLayers.length).toBeGreaterThan(0);
  for (const layer of interiorLayers) expect(layer).toEqual([true, "none"]);
  expect(await snow.evaluate((current, original) => current === original, original)).toBe(true);
  await expect(snow).toBeVisible();

  // Checkout hides, but never remounts or restarts, the same snowfall.
  await page.evaluate(() => {
    const fixture = document.createElement("div");
    fixture.className = "modal-backdrop checkout-backdrop";
    fixture.id = "checkout-fixture";
    document.body.append(fixture);
  });
  await expect(snow).toHaveCSS("visibility", "hidden");
  await page.evaluate(() => document.getElementById("checkout-fixture")?.remove());
  await expect(snow).toBeVisible();
  expect(await snow.evaluate((current, original) => current === original, original)).toBe(true);

  // The rear cover (P39) carries the same edge layer.
  await page.getByRole("button", { name: "Última página", exact: true }).click();
  await expect(app).toHaveAttribute("data-back-cover-state", "closed");
  const rear = page.locator('.back-cover-physics-leaf[data-rear-bridge-page="cover"]');
  expect(await rear.evaluate(edgeLayer)).toMatchObject({ pointerEvents: "none", position: "absolute" });
  expect((await rear.evaluate(edgeLayer)).content).not.toBe("none");
  await page.getByRole("button", { name: "Primera página", exact: true }).click();
  await expect(sign).toBeVisible();
});

/**
 * Hat over the first P of the headline, measured as the visitor sees it: the hat's opaque silhouette
 * (its image alpha, placed by the rendered box and its `rotate` about the centre) against the P's ink
 * (the glyph's own bounds from the font, without the headline's letter-spacing). Results are in P units:
 * x as a fraction of the P ink width from its left edge, y as a fraction of its cap height from its top.
 */
function hatFit(page: Page, scope: string, letterHost: string) {
  return page.evaluate(async ([scope, selector]) => {
    await document.fonts.ready;
    const hat = document.querySelector<HTMLImageElement>(`${scope} .christmas-presale-hat`)!;
    const host = document.querySelector(selector)!;
    const text = [...host.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())!;
    const range = document.createRange();
    const offset = text.textContent!.indexOf("P");
    range.setStart(text, offset);
    range.setEnd(text, offset + 1);
    const letter = range.getBoundingClientRect();
    const style = getComputedStyle(hat);
    const loaded = hat.complete && hat.naturalWidth > 0;
    const base = { src: hat.currentSrc, loaded, rotate: style.rotate, position: style.position, pointerEvents: style.pointerEvents };
    if (!loaded) return { ...base, centredOrigin: false, silhouette: null };

    // P and R ink from the headline's font, measured at 1000px so sub-pixel phone glyphs keep their precision.
    const type = getComputedStyle(host);
    const k = 1000 / Number.parseFloat(type.fontSize);
    const context = document.createElement("canvas").getContext("2d")!;
    context.font = `${type.fontStyle} ${type.fontWeight} 1000px ${type.fontFamily}`;
    const p = context.measureText("P");
    const baseline = letter.top + p.fontBoundingBoxAscent / k;
    const ink = { left: letter.left - p.actualBoundingBoxLeft / k, right: letter.left + p.actualBoundingBoxRight / k, top: baseline - p.actualBoundingBoxAscent / k, bottom: baseline };
    const nextInkLeft = letter.right - context.measureText("R").actualBoundingBoxLeft / k;

    // Opaque hat pixels mapped to the viewport: layout size, rotated about the centre of the rendered box.
    const box = hat.getBoundingClientRect();
    const [width, height] = [Number.parseFloat(style.width), Number.parseFloat(style.height)];
    const [originX, originY] = style.transformOrigin.split(" ").map(Number.parseFloat);
    const angle = (Number.parseFloat(style.rotate) * Math.PI) / 180;
    const canvas = Object.assign(document.createElement("canvas"), { width: hat.naturalWidth, height: hat.naturalHeight });
    const paint = canvas.getContext("2d")!;
    paint.drawImage(hat, 0, 0);
    const alpha = paint.getImageData(0, 0, canvas.width, canvas.height).data;
    const points: [number, number][] = [];
    for (let v = 0; v < canvas.height; v += 2) {
      for (let u = 0; u < canvas.width; u += 2) {
        if (alpha[(v * canvas.width + u) * 4 + 3] <= 128) continue;
        const x = ((u + 0.5) / canvas.width - 0.5) * width, y = ((v + 0.5) / canvas.height - 0.5) * height;
        points.push([box.left + box.width / 2 + x * Math.cos(angle) - y * Math.sin(angle), box.top + box.height / 2 + x * Math.sin(angle) + y * Math.cos(angle)]);
      }
    }
    const inkWidth = ink.right - ink.left, cap = ink.bottom - ink.top;
    const across = (x: number) => (x - ink.left) / inkWidth, down = (y: number) => (y - ink.top) / cap;
    const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
    const lowest = (from: number, to: number) => Math.max(...points.filter(([x]) => x >= ink.left + from * inkWidth && x <= ink.left + to * inkWidth).map(([, y]) => y));
    return {
      ...base,
      centredOrigin: Math.abs(originX - width / 2) < 0.05 && Math.abs(originY - height / 2) < 0.05 && style.scale === "none" && style.transform === "none",
      silhouette: {
        left: across(Math.min(...xs)), right: across(Math.max(...xs)), top: down(Math.min(...ys)), bottom: down(Math.max(...ys)),
        width: (Math.max(...xs) - Math.min(...xs)) / inkWidth, height: (Math.max(...ys) - Math.min(...ys)) / cap,
        /** Deepest opaque hat pixel over the P's stem (its left 30%) and over the whole P. */
        overStem: down(lowest(0, 0.3)), overLetter: down(lowest(0, 1)),
        /** Gap from the hat's rightmost pixel to the R's ink, in P widths. */
        gapToR: (nextInkLeft - Math.max(...xs)) / inkWidth,
      },
    };
  }, [scope, letterHost] as const);
}

test("the velvet Santa hat rests on the P of PREVENTA and the subtitle keeps the headline type, on desktop and phone", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const headline = isMobile ? ".mobile-portrait-cover__presale" : ".desktop-stage-presale > span:first-child";
  const accent = isMobile ? ".mobile-portrait-cover__presale > span" : ".desktop-stage-presale > span + span";
  // The desktop sign stays mounted (hidden) on phones, so every lookup is scoped to the visible headline.
  const scope = isMobile ? ".mobile-portrait-cover" : ".desktop-stage-presale";
  await openCover(page, "0");
  await expect(page.locator(".christmas-presale-hat, .christmas-presale-subtitle")).toHaveCount(0);
  const stock = await nativeLayout(page);

  await openCover(page, "1");
  expect(await nativeLayout(page)).toEqual(stock);
  const hat = page.locator(`${scope} .christmas-presale-hat`);
  await expect(hat).toHaveCount(1);
  await expect(hat).toBeVisible();
  // On the phone the hat lives inside the native headline line, out of flow.
  if (isMobile) await expect(page.locator(".mobile-portrait-cover__presale .christmas-presale-hat")).toHaveCount(1);
  await expect.poll(async () => (await hatFit(page, scope, headline)).loaded).toBe(true);
  const fit = await hatFit(page, scope, headline);
  expect(fit.src).toMatch(/santa-hat-velvet[^/]*\.webp$/);
  expect(fit).toMatchObject({ position: "absolute", pointerEvents: "none" });
  expect(fit.rotate).not.toBe("none");
  expect(fit.centredOrigin, "hat turns only by `rotate` about its centre").toBe(true);
  // The approved seating, the same on desktop and phone (measured ~1.15 P wide, ~0.63 cap high; top ~0.2 cap
  // above the P; cuff ~0.15-0.23 cap down the stem; right end at ~0.71 of the P; pompom ~0.44 P left of it).
  // Bands are in P units, so they hold at every viewport size; each rejects a misplaced or resized hat.
  const hatOnP = fit.silhouette!;
  const band = (value: number, min: number, max: number, what: string) => {
    expect(value, `${what}: ${JSON.stringify(hatOnP)}`).toBeGreaterThanOrEqual(min);
    expect(value, `${what}: ${JSON.stringify(hatOnP)}`).toBeLessThanOrEqual(max);
  };
  // Sized to the letter: a little wider than the P, never a banner nor a speck.
  band(hatOnP.width, 0.95, 1.4, "hat width / P ink width");
  band(hatOnP.height, 0.5, 0.8, "hat height / P cap height");
  // Resting on the P: it rises above the P, and its cuff touches the top of the stem without hiding the letter.
  band(hatOnP.top, -0.45, -0.08, "hat top below the P top");
  band(hatOnP.overStem, 0.05, 0.35, "cuff depth over the stem");
  expect(hatOnP.overLetter, "deepest hat pixel over the P (P stays legible)").toBeLessThanOrEqual(0.35);
  // The cuff's right end rests on the bowl, inside the P: nothing spills onto the R.
  band(hatOnP.right, 0.5, 0.9, "hat right end across the P");
  expect(hatOnP.gapToR, "gap from the hat to the R").toBeGreaterThan(0);
  // The pompom hangs beside the stem, never down to the P's foot.
  band(hatOnP.left, -0.7, -0.2, "pompom left of the P");
  band(hatOnP.bottom, 0.2, 0.6, "pompom depth");

  // Subtitle: same family, upright, the headline's own palette (white words, accent StarVie).
  const line = page.locator(`${scope} .christmas-presale-subtitle`);
  await expect(line).toHaveCount(1);
  await expect(line).toBeVisible();
  await expect(line).toHaveText(subtitle);
  await expect(line).toHaveCSS("position", "absolute");
  const type = await page.evaluate(([lineSelector, headlineSelector, accentSelector]) => {
    const read = (element: Element) => {
      const style = getComputedStyle(element);
      return { family: style.fontFamily, style: style.fontStyle, synthesis: style.fontSynthesisStyle, color: style.color,
        stroke: style.webkitTextStrokeColor, image: style.backgroundImage, size: Number.parseFloat(style.fontSize) };
    };
    const line = document.querySelector(lineSelector)!;
    const brand = line.querySelector("b")!;
    const words = [...line.querySelectorAll("*")].concat(line).filter(element => element !== brand);
    return { line: read(line), brand: read(brand), words: words.map(read), headline: read(document.querySelector(headlineSelector)!), accent: read(document.querySelector(accentSelector)!) };
  }, [`${scope} .christmas-presale-subtitle`, headline, accent] as const);
  expect(type.line.family).toBe(type.headline.family);
  expect(type.brand.family).toBe(type.headline.family);
  for (const part of [type.line, type.brand, ...type.words]) expect(part.style).toBe("normal");
  expect(type.line.size).toBeGreaterThanOrEqual(10);
  if (isMobile) {
    // Pearl and red-metal finishes of the phone headline.
    expect(type.line.image).toBe(type.headline.image);
    expect(type.brand.image).toBe(type.accent.image);
  } else {
    // The desktop headline is lit by its outline colour: white words, warm red StarVie.
    expect(type.line.color).toBe(type.headline.stroke);
    expect(type.brand.color).toBe(type.accent.stroke);
  }
  expect(type.brand.color).not.toBe("rgb(232, 185, 87)");
  // Below the headline, inside the cover/stage.
  const [lineBox, headBox] = [await line.boundingBox(), await page.locator(isMobile ? ".mobile-portrait-cover__presale" : ".desktop-stage-presale").boundingBox()];
  expect(lineBox!.y).toBeGreaterThanOrEqual(headBox!.y + headBox!.height - 1);
  expect(lineBox!.x).toBeGreaterThanOrEqual(0);
  expect(lineBox!.x + lineBox!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("the subtitle reads as its own phrase after the headline, and the separating space paints nothing", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const scope = isMobile ? ".mobile-portrait-cover" : ".desktop-stage-presale";
  await openCover(page, "0");
  const stock = await nativeLayout(page);
  await openCover(page, "1");
  expect(await nativeLayout(page)).toEqual(stock);
  const line = page.locator(`${scope} .christmas-presale-subtitle`);
  await expect(line).toBeVisible();
  await expect(line).toHaveText(subtitle);
  // Text content and the ARIA tree keep a real word break between EXCLUSIVA and the subtitle.
  if (isMobile) await expect(page.locator(".mobile-portrait-cover__title")).toContainText(`PREVENTA EXCLUSIVA ${subtitle}`);
  else {
    await expect(page.locator(scope)).toHaveText(`PREVENTA EXCLUSIVA ${subtitle}`);
    expect(await page.locator(scope).ariaSnapshot()).toBe(`- paragraph:\n  - text: PREVENTA EXCLUSIVA\n  - emphasis: ${subtitle}`);
  }
  // That break is a collapsed leading space: zero painted width, still two centred lines.
  const lead = await line.evaluate(element => {
    const text = element.firstChild!;
    const length = /^\s*/.exec(text.textContent!)![0].length;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, length);
    return { length, width: range.getBoundingClientRect().width,
      lines: Math.round(element.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(element).lineHeight)) };
  });
  expect(lead).toMatchObject({ width: 0, lines: 2 });
  expect(lead.length).toBeGreaterThan(0);
});

/** Backgrounds of the document root, the catalogue and its stage, as computed by the browser. */
function surfaces(page: Page) {
  return page.evaluate(() => {
    const read = (element: Element) => {
      const style = getComputedStyle(element);
      return { image: style.backgroundImage, color: style.backgroundColor };
    };
    // Christmas background rules active at this viewport, and which of them the root and the catalogue match.
    const active: string[] = [];
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSMediaRule) { if (matchMedia(rule.conditionText).matches) walk(rule.cssRules); }
        else if (rule instanceof CSSStyleRule && rule.selectorText.includes("data-christmas-mode") && !rule.selectorText.includes("::")
          && (rule.style.backgroundImage || rule.style.backgroundColor)) active.push(rule.selectorText);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    const app = document.querySelector(".catalog-app")!;
    return {
      hoverNone: matchMedia("(hover: none)").matches,
      rootRules: active.filter(selector => document.documentElement.matches(selector)),
      appRules: active.filter(selector => app.matches(selector)),
      root: read(document.documentElement),
      app: read(document.querySelector(".catalog-app")!),
      stage: read(document.querySelector(".catalog-app > .magazine-stage")!),
    };
  });
}

test("tablet and touch holiday backgrounds target only the catalogue and keep its approved look", async ({ browser, baseURL, isMobile }) => {
  test.skip(isMobile, "own tablet/touch contexts; runs once");
  const cases = [
    { name: "tablet portrait touch", options: { viewport: { width: 834, height: 1194 }, isMobile: true, hasTouch: true }, hoverNone: true },
    { name: "touch landscape", options: { viewport: { width: 1194, height: 834 }, isMobile: true, hasTouch: true }, hoverNone: true },
    { name: "tablet width, fine pointer", options: { viewport: { width: 900, height: 700 } }, hoverNone: false },
  ];
  for (const { name, options, hoverNone } of cases) {
    const context = await browser.newContext({ ...options, baseURL, reducedMotion: "reduce" });
    const page = await context.newPage();
    await openCover(page, "0");
    const off = await surfaces(page);
    expect(off.hoverNone, name).toBe(hoverNone);
    expect(off.rootRules, name).toEqual([]);
    expect(off.appRules, name).toEqual([]);
    expect(off.app, name).toEqual({ image: "none", color: "rgb(21, 22, 25)" });
    expect(off.stage.image, name).toContain("radial-gradient");
    await openCover(page, "1");
    const on = await surfaces(page);
    // The holiday background rules apply to the catalogue only, never to the document root.
    expect(on.rootRules, name).toEqual([]);
    expect(on.appRules.length, name).toBeGreaterThan(0);
    // Approved look unchanged: the root and the catalogue keep their stock surfaces; only the stage is dimmed.
    expect(on.root, name).toEqual(off.root);
    expect(on.app, name).toEqual(off.app);
    expect(on.stage, name).toEqual({ image: "none", color: "rgba(8, 9, 11, 0.22)" });
    await context.close();
  }
});

test("Christmas Mode keeps the stock mobile cover, gestures and wall mural", async ({ page, isMobile }) => {
  test.skip(!isMobile, "portrait phone only");
  await openCover(page, "0");
  const stock = await nativeLayout(page);
  await openCover(page, "1");
  expect(await nativeLayout(page)).toEqual(stock);
  await expect(page.locator(".mobile-portrait-cover__presale")).toHaveText("PREVENTA EXCLUSIVA");
  await expect(page.locator(".christmas-mobile-cover, .christmas-mobile-brand")).toHaveCount(0);
  await expect(page.getByText("Toca un lado o desliza la hoja")).toBeVisible();
  const edge = page.locator(".christmas-cover-edge");
  await expect(edge).toBeVisible();
  await expect(edge).toHaveCSS("pointer-events", "none");
  const leaf = page.locator('.catalog-leaf[data-book-index="0"]');
  const [leafBox, edgeBox] = [await leaf.boundingBox(), await edge.boundingBox()];
  expect(edgeBox!.height).toBeLessThanOrEqual(leafBox!.height * 0.2);
  expect(await leaf.evaluate(edgeLayer)).toMatchObject({ pointerEvents: "none", position: "absolute" });
  expect((await leaf.evaluate(edgeLayer)).content).not.toBe("none");

  const snow = page.locator(".christmas-stage-snow");
  const original = await snow.elementHandle();
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click();
  await expect(page.locator(".catalog-app")).not.toHaveClass(/cover-active/);
  expect(await snow.evaluate((current, original) => current === original, original)).toBe(true);
  await expect(snow).toHaveCSS("pointer-events", "none");
});

type SnowSample = { same: boolean; inApp: boolean; inStage: boolean; visible: boolean; opacity: string; mask: string; times: number[]; sameAnimations: boolean; running: boolean };

/** Per-frame sampler of the one global snowfall: identity, placement, look and its three CSS animations. */
function startSnowSampler(page: Page) {
  return page.evaluate(() => {
    const snow = document.querySelector(".christmas-stage-snow")!;
    const animations = [...snow.querySelectorAll("span")].map(span => span.getAnimations()[0]);
    const state = { stop: false, samples: [] as unknown[], sample: () => {} };
    (window as unknown as { __snow: typeof state }).__snow = state;
    const sample = () => {
      const current = document.querySelector(".christmas-stage-snow");
      const style = current ? getComputedStyle(current) : null;
      const live = current ? [...current.querySelectorAll("span")].map(span => span.getAnimations()[0]) : [];
      state.samples.push({
        same: current === snow && snow.isConnected,
        inApp: current?.parentElement?.classList.contains("catalog-app") ?? false,
        inStage: Boolean(current?.closest(".magazine-stage")),
        visible: Boolean(style && style.display !== "none" && style.visibility === "visible" && Number(style.opacity) >= 0.5),
        opacity: style?.opacity ?? "",
        mask: style?.maskImage ?? "",
        times: live.map(animation => Number(animation?.currentTime ?? -1)),
        sameAnimations: live.length === 3 && live.every((animation, index) => animation === animations[index]),
        running: live.every(animation => animation?.playState === "running"),
      });
      if (!state.stop) requestAnimationFrame(sample);
    };
    state.sample = sample;
    sample();
  });
}
async function stopSnowSampler(page: Page) {
  return page.evaluate(() => {
    const state = (window as unknown as { __snow: { stop: boolean; samples: unknown[]; sample: () => void } }).__snow;
    state.stop = true;
    state.sample(); // one final synchronous sample of the current state
    return state.samples;
  }) as Promise<SnowSample[]>;
}
/** Every frame: the same mounted layer, outside the stage, visible with one look, animations never reset. */
function expectSteadySnow(samples: SnowSample[], look: { opacity: string; mask: string }) {
  expect(samples.length).toBeGreaterThan(10);
  for (const sample of samples) {
    expect(sample).toMatchObject({ same: true, inApp: true, inStage: false, visible: true, sameAnimations: true, running: true, ...look });
  }
  for (let index = 1; index < samples.length; index++) {
    samples[index].times.forEach((time, layer) => expect(time).toBeGreaterThanOrEqual(samples[index - 1].times[layer]));
  }
  expect(samples.at(-1)!.times[0]).toBeGreaterThan(samples[0].times[0]);
}

test("the snowfall is one global viewer layer that persists through page turns and section switches until checkout", async ({ page }) => {
  const app = page.locator(".catalog-app");
  const snow = page.locator(".christmas-stage-snow");
  const idle = () => expect(app).toHaveAttribute("data-book-transition", "idle");
  await page.goto("/?christmas=0");
  await expect(app).toHaveClass(/cover-ready/);
  const stockStage = await page.locator(".magazine-stage").boundingBox();
  const stockControls = await page.locator(".page-controls").boundingBox();

  await openCover(page, "1");
  await expect(page.locator(".christmas-arrival")).toHaveCount(0);
  // A direct child of the viewer, outside the stage and any keyed page, spanning exactly the stage box.
  expect(await snow.evaluate(element => [element.parentElement?.classList.contains("catalog-app"), Boolean(element.closest(".magazine-stage"))])).toEqual([true, false]);
  expect(await page.locator(".magazine-stage").boundingBox()).toEqual(stockStage);
  expect(await page.locator(".page-controls").boundingBox()).toEqual(stockControls);
  expect(await snow.boundingBox()).toEqual(stockStage);
  await expect(snow).toHaveCSS("pointer-events", "none");
  const look = await snow.evaluate(element => ({ opacity: getComputedStyle(element).opacity, mask: getComputedStyle(element).maskImage }));

  // Real first -> interior turn with the native control.
  await startSnowSampler(page);
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click();
  await expect(app).not.toHaveClass(/cover-active/);
  await idle();
  expectSteadySnow(await stopSnowSampler(page), look);

  // Both real section switches from the toolbar.
  for (const section of ["STARLAB", "COLECCIÓN 2027"]) {
    await startSnowSampler(page);
    const button = page.getByRole("button", { name: section, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await idle();
    expectSteadySnow(await stopSnowSampler(page), look);
  }

  // The layer never takes input: the native controls and the toolbar stay on top of hit testing.
  const hits = await page.evaluate(() => {
    const at = (selector: string) => {
      const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2)?.closest(selector) != null;
    };
    return [at(".page-controls"), at(".catalog-toolbar"), at(".page-flip-host")];
  });
  expect(hits).toEqual([true, true, true]);

  // Checkout only hides it; the same progressing animations resume on close.
  await startSnowSampler(page);
  await page.evaluate(() => {
    const fixture = document.createElement("div");
    fixture.className = "modal-backdrop checkout-backdrop";
    fixture.id = "checkout-fixture";
    document.body.append(fixture);
  });
  await expect(snow).toHaveCSS("visibility", "hidden");
  const hidden = await stopSnowSampler(page);
  expect(hidden.at(-1)).toMatchObject({ same: true, inApp: true, visible: false, sameAnimations: true, running: true });
  await startSnowSampler(page);
  await page.evaluate(() => document.getElementById("checkout-fixture")?.remove());
  await expect(snow).toBeVisible();
  const back = await stopSnowSampler(page);
  expect(back.at(-1)).toMatchObject({ same: true, inApp: true, visible: true, sameAnimations: true, running: true, ...look });
  // Same animation objects, never reset: the clock keeps going past where checkout found it.
  expect(back.at(-1)!.times[0]).toBeGreaterThanOrEqual(hidden[0].times[0]);
  await expect.poll(() => snow.evaluate(element => Number(element.querySelector("span")!.getAnimations()[0].currentTime))).toBeGreaterThan(hidden[0].times[0]);

  // Navigation still works through the layer.
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click();
  await idle();
  await expect(page.getByTestId("page-indicator")).toBeVisible();
});

/** Document-time log of every arrival node added to or removed from the page. */
function trackArrival(page: Page) {
  return page.addInitScript(() => {
    const log = { added: 0, removedAt: -1 };
    (window as unknown as { __arrival: typeof log }).__arrival = log;
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) if ((node as Element).classList?.contains("christmas-arrival")) log.added += 1;
        for (const node of record.removedNodes) if ((node as Element).classList?.contains("christmas-arrival")) log.removedAt = performance.now();
      }
    }).observe(document, { childList: true, subtree: true });
  });
}
const arrivalLog = (page: Page) => page.evaluate(() => (window as unknown as { __arrival: { added: number; removedAt: number } }).__arrival);
/** The arrival never outlives 1.7 s of document time; a skip must beat that deadline. */
const ARRIVAL_MS = 1700;
/** The GSAP Frozen Star cinematic's own requests: its tagline asset and its lazy module (dev source or hashed build output). */
const isCinemaRequest = (url: URL) => /\/starvie-tagline-2027[^/]*\.webp$|\/christmasCinematic(?:-[\w-]+)?\.(?:ts|js)$/.test(url.pathname);
/** These tests cover the original logo arrival, so the GSAP cinematic is made to fail: its requests are rejected. */
const rejectCinematic = (page: Page) => page.route(isCinemaRequest, route => route.fulfill({ status: 404, body: "" }));

test("the Christmas arrival restarts on reload, without a blocking layer or motion for reduced-motion users", async ({ page }) => {
  await rejectCinematic(page);
  const media: string[] = [];
  page.on("request", request => { if (request.resourceType() === "media") media.push(request.url()); });
  await page.addInitScript(() => {
    document.addEventListener("animationstart", event => {
      const arrival = event.target as HTMLElement;
      if (arrival.classList.contains("christmas-arrival")) {
        const styles = getComputedStyle(arrival);
        document.documentElement.dataset.arrivalTest = `${styles.animationDuration},${styles.pointerEvents},${arrival.querySelector("img")?.alt}`;
      }
    });
  });
  const arrival = page.locator(".christmas-arrival");
  const root = page.locator("html");
  await page.goto("/?christmas=1");
  await expect(root).toHaveAttribute("data-arrival-test", "1.7s,none,StarVie");
  await expect(arrival).toBeHidden();
  // Without a configured clip the authentic logo fallback plays: no video, no media request.
  expect(media).toEqual([]);
  await page.reload({ waitUntil: "commit" });
  await expect(root).toHaveAttribute("data-arrival-test", "1.7s,none,StarVie");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(arrival).toHaveCount(0);
  await page.reload();
  await expect(arrival).toHaveCount(0);
  await expect(page.locator(".christmas-stage-snow")).toBeHidden();
  await expect(page.getByRole("button", { name: "Página siguiente", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Saltar", exact: true })).toHaveCount(0);
  expect(media).toEqual([]);
});

test("Saltar ends the arrival at once by keyboard, pointer or Esc, without losing focus or turning the page", async ({ page }) => {
  await rejectCinematic(page);
  await trackArrival(page);
  const app = page.locator(".catalog-app");
  const arrival = page.locator(".christmas-arrival");
  const skip = page.getByRole("button", { name: "Saltar", exact: true });

  // Keyboard: the control is the first tab stop and the render stays decorative.
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(skip).toBeVisible();
  await expect(skip).toHaveText("Saltar");
  expect(await arrival.getAttribute("aria-hidden")).toBeNull();
  await expect(arrival.locator(".christmas-arrival__stage")).toHaveAttribute("aria-hidden", "true");
  await skip.focus();
  await page.keyboard.press("Enter");
  await expect(arrival).toHaveCount(0);
  expect((await arrivalLog(page)).removedAt).toBeLessThan(ARRIVAL_MS - 10);
  await expect(app).toHaveClass(/cover-active/);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest("#root")))).toBe(true);

  // Pointer: the click ends the arrival and reaches nothing underneath.
  await page.reload({ waitUntil: "commit" });
  await skip.click();
  await expect(arrival).toHaveCount(0);
  expect((await arrivalLog(page)).removedAt).toBeLessThan(ARRIVAL_MS - 10);
  await expect(app).toHaveClass(/cover-active/);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Esc: same result; native navigation still works afterwards.
  await page.reload({ waitUntil: "commit" });
  await expect(skip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(arrival).toHaveCount(0);
  expect((await arrivalLog(page)).removedAt).toBeLessThan(ARRIVAL_MS - 10);
  await expect(app).toHaveClass(/cover-ready/);
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click();
  await expect(app).not.toHaveClass(/cover-active/);
  expect((await arrivalLog(page)).added).toBe(1);
});

test("switching to reduced motion mid-flight removes the arrival for good", async ({ page }) => {
  await rejectCinematic(page);
  await trackArrival(page);
  const arrival = page.locator(".christmas-arrival");
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reducedAt = await page.evaluate(() => performance.now());
  await expect(arrival).toHaveCount(0);
  expect((await arrivalLog(page)).removedAt).toBeLessThan(Math.min(ARRIVAL_MS - 10, reducedAt + 400));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(arrival).toHaveCount(0);
  expect((await arrivalLog(page)).added).toBe(1);
});

/** Serves the entry document with the local intro clip seam pointed at `clip`. */
async function withIntroClip(page: Page, clip: string) {
  await page.route(url => url.pathname === "/", async route => {
    const response = await route.fetch();
    const html = await response.text();
    const seam = 'name="starvie-christmas-intro" content=""';
    expect(html).toContain(seam);
    await route.fulfill({ response, body: html.replace(seam, `name="starvie-christmas-intro" content="${clip}"`) });
  });
}

test("a failing local intro clip falls back to the logo; reduced motion and mode off never fetch it", async ({ page }) => {
  await trackArrival(page);
  const hits: string[] = [];
  const cinema: string[] = [];
  page.on("request", request => { if (isCinemaRequest(new URL(request.url()))) cinema.push(request.url()); });
  await withIntroClip(page, "/christmas-intro-test.webm");
  await page.route("**/christmas-intro-test.webm", route => { hits.push(route.request().url()); return route.fulfill({ status: 404, body: "" }); });
  const arrival = page.locator(".christmas-arrival");

  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival).toHaveAttribute("data-arrival-media", "failed");
  await expect(arrival.locator("video")).toHaveCount(0);
  await expect(arrival.locator(".christmas-arrival__crest img")).toBeVisible();
  await expect(arrival).toHaveCount(0);
  expect(hits.length).toBe(1);
  // A configured clip keeps the original clip/logo arrival: the GSAP cinematic is never fetched.
  expect(cinema).toEqual([]);
  await expect(page.locator(".xc-root")).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(page.locator(".catalog-app")).toHaveClass(/cover-ready/);
  await page.goto("/?christmas=0");
  await expect(page.locator(".catalog-app")).toHaveClass(/cover-ready/);
  expect(hits.length).toBe(1);
  expect(cinema).toEqual([]);
});

test("a playing local intro clip is shown muted, with the logo kept for its last beat", async ({ page }) => {
  // A real, locally generated WebM: no external asset and no network.
  await page.goto("/?christmas=0");
  const webm = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 36 });
    const context = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = event => chunks.push(event.data);
    let frame = 0;
    const paint = setInterval(() => { context.fillStyle = frame++ % 2 ? "#a00" : "#fa0"; context.fillRect(0, 0, 64, 36); }, 33);
    recorder.start();
    await new Promise(resolve => setTimeout(resolve, 1200));
    await new Promise(resolve => { recorder.onstop = resolve; recorder.stop(); });
    clearInterval(paint);
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""));
  });
  await trackArrival(page);
  await withIntroClip(page, "/christmas-intro-test.webm");
  await page.route("**/christmas-intro-test.webm", route => route.fulfill({ status: 200, contentType: "video/webm", body: Buffer.from(webm, "base64") }));
  const arrival = page.locator(".christmas-arrival");

  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival).toHaveAttribute("data-arrival-media", "playing");
  const clip = arrival.locator("video.christmas-arrival__clip");
  await expect(clip).toHaveCSS("opacity", "1");
  expect(await clip.evaluate((video: HTMLVideoElement) => [video.muted, video.closest("[aria-hidden]")?.className])).toEqual([true, "christmas-arrival__stage"]);
  await expect(arrival.locator(".christmas-arrival__crest")).toHaveCSS("animation-name", "christmas-last-beat");
  await expect(arrival).toHaveCount(0);
  expect((await arrivalLog(page)).added).toBe(1);
});

test("Christmas Mode off preserves the standard cover and native navigation", async ({ page }) => {
  await page.goto("/?christmas=0");
  const app = page.locator(".catalog-app");
  await expect(app).toHaveClass(/cover-active/);
  await expect(app).not.toHaveAttribute("data-christmas-mode", "true");
  await expect(page.locator(".christmas-arrival, .christmas-stage-snow")).toHaveCount(0);
  await expect(page.locator(".christmas-presale-hat, .christmas-presale-subtitle")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Saltar", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click();
  await expect(app).not.toHaveClass(/cover-active/);
});

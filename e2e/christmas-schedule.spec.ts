import { expect, test, type Page } from "@playwright/test";

/**
 * Shipped Christmas Mode schedule: on for December 2026 in Argentina business time (UTC-03, no DST on these dates),
 * off from local midnight of 1 January 2027. Every instant is an absolute UTC moment, so the browser time zone never matters.
 */
const at = (iso: string) => new Date(iso);
const LAST_NOVEMBER_INSTANT = at("2026-12-01T02:59:59.999Z"); // 30 Nov 2026 23:59:59.999 ART
const DECEMBER_START = at("2026-12-01T03:00:00.000Z"); // 1 Dec 2026 00:00 ART
const MID_DECEMBER = at("2026-12-10T15:00:00.000Z");
const LAST_DECEMBER_INSTANT = at("2027-01-01T02:59:59.999Z"); // 31 Dec 2026 23:59:59.999 ART
const NEW_YEAR = at("2027-01-01T03:00:00.000Z"); // 1 Jan 2027 00:00 ART
const SCHEDULE: [string, Date, boolean][] = [
  ["December 2025 (another year)", at("2025-12-15T15:00:00.000Z"), false],
  ["the last instant of November 2026", LAST_NOVEMBER_INSTANT, false],
  ["the first instant of December 2026", DECEMBER_START, true],
  ["mid December 2026", MID_DECEMBER, true],
  ["the last instant of 31 December 2026", LAST_DECEMBER_INSTANT, true],
  ["local midnight of 1 January 2027", NEW_YEAR, false],
  ["later in January 2027", at("2027-01-20T15:00:00.000Z"), false],
  ["December 2027 (another year)", at("2027-12-15T15:00:00.000Z"), false],
];

/** Whether the document resolved Christmas Mode, read before and after React through the public DOM. */
async function christmasState(page: Page) {
  const app = page.locator(".catalog-app");
  await expect(app).toHaveClass(/cover-ready/);
  return {
    root: await page.evaluate(() => document.documentElement.dataset.christmasMode ?? null),
    app: await app.getAttribute("data-christmas-mode"),
    snow: await page.locator(".christmas-stage-snow").count(),
  };
}
const ON = { root: "true", app: "true", snow: 1 };
const OFF = { root: null, app: null, snow: 0 };

/** Serves the entry document with the `starvie-christmas-mode` meta set to `value`, everything else unchanged. */
async function withModeMeta(page: Page, value: string) {
  await page.route(url => url.pathname === "/", async route => {
    const response = await route.fetch();
    const html = await response.text();
    const shipped = 'name="starvie-christmas-mode" content="auto"';
    expect(html).toContain(shipped);
    await route.fulfill({ response, body: html.replace(shipped, `name="starvie-christmas-mode" content="${value}"`) });
  });
}

for (const timezoneId of ["America/Argentina/Buenos_Aires", "UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
  test.describe(`in the ${timezoneId} time zone`, () => {
    test.use({ timezoneId });

    test("the shipped default follows December 2026 in Argentina time, evaluated on each load", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const [moment, time, on] of SCHEDULE) {
        await page.clock.setFixedTime(time);
        await page.goto("/");
        expect(await christmasState(page), moment).toEqual(on ? ON : OFF);
      }
    });
  });
}

test("the shipped switch is auto, and ?christmas=1/0 still wins in both directions", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(MID_DECEMBER);
  await page.goto("/");
  expect(await page.locator('meta[name="starvie-christmas-mode"]').getAttribute("content")).toBe("auto");
  await page.goto("/?christmas=0");
  expect(await christmasState(page)).toEqual(OFF);
  await page.clock.setFixedTime(NEW_YEAR);
  await page.goto("/?christmas=1");
  expect(await christmasState(page)).toEqual(ON);
  await page.clock.setFixedTime(LAST_NOVEMBER_INSTANT);
  await page.goto("/?christmas=1");
  expect(await christmasState(page)).toEqual(ON);
});

test("the meta overrides keep their meaning: on forces it outside December, off disables it inside, the URL beats both", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await withModeMeta(page, "on");
  await page.clock.setFixedTime(NEW_YEAR);
  await page.goto("/");
  expect(await christmasState(page)).toEqual(ON);
  await page.goto("/?christmas=0");
  expect(await christmasState(page)).toEqual(OFF);

  await page.unrouteAll({ behavior: "wait" });
  await withModeMeta(page, "off");
  await page.clock.setFixedTime(MID_DECEMBER);
  await page.goto("/");
  expect(await christmasState(page)).toEqual(OFF);
  await page.goto("/?christmas=1");
  expect(await christmasState(page)).toEqual(ON);
});

test("crossing the New Year cutoff never reloads or switches an open document; the next load is off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(LAST_DECEMBER_INSTANT);
  await page.goto("/");
  expect(await christmasState(page)).toEqual(ON);
  await page.evaluate(() => { (window as unknown as { __sameDocument: boolean }).__sameDocument = true; });
  await page.clock.setFixedTime(at("2027-01-01T03:00:05.000Z"));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true);
  expect(await christmasState(page)).toEqual(ON);
  await page.reload();
  expect(await christmasState(page)).toEqual(OFF);
});

/** The Frozen Star module (dev source or hashed build chunk). */
const isCinemaModule = (url: URL) => /\/christmasCinematic(?:-[\w-]+)?\.(?:ts|js)$/.test(url.pathname);

/** Which intro the visitor got: the arrival's states, whether the film mounted and whether the legacy logo or ring ever painted. */
function watchIntro(page: Page) {
  return page.addInitScript(() => {
    const log = { states: [] as string[], film: false, legacy: false };
    (window as unknown as { __intro: typeof log }).__intro = log;
    const look = () => {
      for (const node of document.querySelectorAll(".christmas-arrival__crest, .christmas-arrival__ring, .christmas-arrival__sparks")) {
        if (getComputedStyle(node).visibility === "visible" && node.getBoundingClientRect().width > 0) log.legacy = true;
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          const element = node as HTMLElement;
          if (element.classList?.contains("christmas-arrival")) log.states.push(element.dataset.arrivalCinema ?? "none");
          if (element.classList?.contains("xc-root")) log.film = true;
        }
        if (record.attributeName === "data-arrival-cinema") log.states.push((record.target as HTMLElement).dataset.arrivalCinema ?? "none");
      }
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-arrival-cinema"] });
  });
}
const introLog = (page: Page) => page.evaluate(() => (window as unknown as { __intro: { states: string[]; film: boolean; legacy: boolean } }).__intro);

// Each Playwright test runs in a fresh browser context: a first visit with no cache, cookies or storage.
const FIRST_VISITS: [string, Date, string, boolean][] = [
  ["the first instant of December 2026", DECEMBER_START, "/", true],
  ["the last instant of 31 December 2026", LAST_DECEMBER_INSTANT, "/", true],
  ["local midnight of 1 January 2027", NEW_YEAR, "/", false],
  ["?christmas=1 after the New Year cutoff", NEW_YEAR, "/?christmas=1", true],
  ["?christmas=0 in December", MID_DECEMBER, "/?christmas=0", false],
];
for (const [moment, time, path, on] of FIRST_VISITS) {
  test(`a slow first visit at ${moment} gets ${on ? "Frozen Star" : "no intro"}, on the same condition as the catalogue`, async ({ page }) => {
    await page.clock.setFixedTime(time);
    await watchIntro(page);
    const cinema: string[] = [];
    page.on("request", request => { if (isCinemaModule(new URL(request.url()))) cinema.push(request.url()); });
    // A slow cold load: the film's module answers only after 1.8 s of document time (past the old 1 s decision).
    let release!: () => void;
    const released = new Promise<void>(resolve => { release = resolve; });
    await page.route(isCinemaModule, route => released.then(() => route.continue()));
    await page.goto(path, { waitUntil: "commit" });
    await page.waitForFunction(() => performance.now() >= 1800, null, { polling: "raf" });
    // While the film still loads, the visitor already sees the CSS frozen star (and only when the mode is on).
    if (on) await expect(page.locator(".christmas-arrival[data-arrival-scene=frozen] .christmas-arrival__star"), moment).toBeVisible();
    else await expect(page.locator(".christmas-arrival__star"), moment).toHaveCount(0);
    release();
    if (on) {
      await expect(page.locator(".xc-root")).toBeAttached();
      // The film is not timed here (the fixed clock freezes GSAP); Esc ends it as a visitor would.
      await page.keyboard.press("Escape");
      await expect(page.locator(".christmas-arrival")).toHaveCount(0);
    }
    expect(await christmasState(page), moment).toEqual(on ? ON : OFF);
    await expect(page.locator(".christmas-arrival")).toHaveCount(0);
    expect(await introLog(page), moment).toEqual(on ? { states: ["pending", "playing"], film: true, legacy: false } : { states: [], film: false, legacy: false });
    if (!on) expect(cinema, moment).toEqual([]);
  });
}

test("an automatic December load keeps the skippable intro and native navigation", async ({ page }) => {
  await page.clock.setFixedTime(MID_DECEMBER);
  const app = page.locator(".catalog-app");
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator(".christmas-arrival")).toHaveCount(1);
  await page.getByRole("button", { name: "Saltar", exact: true }).click();
  await expect(page.locator(".christmas-arrival")).toHaveCount(0);
  await expect(app).toHaveAttribute("data-christmas-mode", "true");
  await expect(app).toHaveClass(/cover-ready/);
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click();
  await expect(app).not.toHaveClass(/cover-active/);
});

test("the viewer lab stays outside Christmas Mode even in December", async ({ page }) => {
  await page.clock.setFixedTime(MID_DECEMBER);
  await page.goto("/?viewer-lab");
  await page.waitForLoadState("load");
  expect(await page.evaluate(() => document.documentElement.dataset.christmasMode ?? null)).toBeNull();
  await expect(page.locator(".christmas-arrival")).toHaveCount(0);
});

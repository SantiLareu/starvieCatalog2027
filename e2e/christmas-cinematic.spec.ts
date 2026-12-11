import { expect, test, type Page, type Route } from "@playwright/test";

/** The retired Santa intro shots (derivatives or originals) must never be requested. */
const isSanta = (url: URL) => /\/(01-santa-ready|02-santa-impact|03-ball-flight|04-logo-background)[^/]*\.(?:webp|png)$/.test(url.pathname);
/** The lazily loaded GSAP cinematic module (dev source or hashed build chunk), never its small loader. */
const isCinemaModule = (url: URL) => /\/christmasCinematic(?:-[\w-]+)?\.(?:ts|js)$/.test(url.pathname);
/** The GSAP library itself: a hashed build chunk or the dev pre-bundle. */
const isGsap = (url: URL) => /\/gsap(?:-[\w-]+)?\.js$/.test(url.pathname);
const OFFICIAL_LOGO = /\/starvie-wall-logo[^/]*\.webp$/;
/** Frozen Star's only extra asset, the cover tagline: a dev source URL, or inlined as a data URI by the build. */
const TAGLINE = /\/starvie-tagline-2027[^/]*\.webp$|^data:image\/webp;base64,/;
const TAGLINE_SIZE = [617, 32];
const BEATS = ["appearance", "activation", "breakthrough", "resolve"] as const;
const BEAT_AT = [0, 0.85, 1.4, 2.3];
/** The film lasts 3.8 s: the full lockup holds from about 2.3 s until 3.55 s, then fades onto the catalog. */
const CINEMA_S = 3.8;
const LOCKUP_BY_S = 2.35;
const HOLD_UNTIL_S = 3.55;
const HOLD_MIN_S = 1.2;
/** The original logo arrival ends at 1.7 s of document time. */
const LOGO_MS = 1700;
/** Any instant of the campaign: the film's controlled clock starts here (the ?christmas=1 override decides the mode anyway). */
const FILM_CLOCK = Date.UTC(2026, 11, 15, 15);
/** Film plus its 600 ms watchdog margin and a little more: an unfinished film would be cut by the watchdog inside this span. */
const FILM_RUN_MS = CINEMA_S * 1000 + 600 + 400;

type Box = [number, number, number, number];
type Sample = {
  t: number;
  beat: string;
  star: number;
  ice: number;
  red: number;
  wordmark: number;
  tagline: number;
  world: string;
  starTransform: string;
  imgs: string[];
  taglineSize: number[];
  canvases: number;
  crop: Box;
  lockup: Box;
  shell: string;
  root: number;
  /** Signature of the snow/particle canvas, taken a few times while the lockup holds. */
  fx: string;
};
type CinemaLog = {
  arrivals: number;
  cinemaRoots: number;
  startedAt: number;
  removedAt: number;
  cinemaRemovedAt: number;
  crestSeen: boolean;
  states: [string, number][];
  /** Film beat changes, timed by the mutation GSAP's own update makes (not by a sampling frame). */
  beatTimes: [string, number][];
  samples: Sample[];
};

/** Per animation frame, what the visitor sees of the arrival and of the cinematic inside it. */
function recordCinema(page: Page) {
  return page.addInitScript(() => {
    const log = { arrivals: 0, cinemaRoots: 0, startedAt: -1, removedAt: -1, cinemaRemovedAt: -1, crestSeen: false, states: [] as [string, number][], beatTimes: [] as [string, number][], samples: [] as unknown[] };
    (window as unknown as { __cinema: typeof log }).__cinema = log;
    const opacity = (element: Element | null) => (element ? Number(getComputedStyle(element).opacity) : -1);
    let fxAt = -1;
    const fxSignature = (canvas: HTMLCanvasElement | null, t: number) => {
      if (!canvas || t < 2.2 || t > 3.6 || t - fxAt < 0.2) return "";
      fxAt = t;
      const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
      let sum = 0;
      for (let i = 3; i < data.length; i += 4) sum = (sum + data[i] * (1 + (i % 9973))) % 2147483647;
      return String(sum);
    };
    const box = (element: Element | null) => {
      const rect = element?.getBoundingClientRect();
      return rect ? [rect.left, rect.top, rect.width, rect.height] : [0, 0, 0, 0];
    };
    const sample = () => {
      const arrival = document.querySelector<HTMLElement>(".christmas-arrival");
      const crest = arrival?.querySelector<HTMLElement>(".christmas-arrival__crest");
      if (crest && getComputedStyle(crest).visibility === "visible" && crest.getBoundingClientRect().width > 0) log.crestSeen = true;
      const root = arrival?.querySelector<HTMLElement>(".xc-root");
      if (arrival && root) {
        const shell = getComputedStyle(arrival);
        const t = (performance.now() - log.startedAt) / 1000;
        log.samples.push({
          t,
          beat: root.dataset.christmasBeat ?? "",
          star: opacity(root.querySelector(".xc-star")),
          ice: opacity(root.querySelector(".xc-ice")),
          red: opacity(root.querySelector(".xc-star-red")),
          wordmark: opacity(root.querySelector(".xc-wordmark")),
          tagline: opacity(root.querySelector(".xc-tagline")),
          world: root.querySelector<HTMLElement>(".xc-world")?.style.transform ?? "",
          starTransform: root.querySelector<HTMLElement>(".xc-star")?.style.transform ?? "",
          imgs: [...root.querySelectorAll("img")].map(img => img.currentSrc),
          taglineSize: [root.querySelector<HTMLImageElement>(".xc-tagline")?.naturalWidth ?? 0, root.querySelector<HTMLImageElement>(".xc-tagline")?.naturalHeight ?? 0],
          canvases: root.querySelectorAll("canvas").length,
          crop: box(root.querySelector(".xc-star-crop")),
          lockup: box(root.querySelector(".xc-wordmark")),
          shell: `${shell.backgroundImage}|${shell.backgroundColor}|${shell.animationName}`,
          root: opacity(root),
          fx: fxSignature(root.querySelector<HTMLCanvasElement>(".xc-fx"), t),
        });
      }
      requestAnimationFrame(sample);
    };
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          const element = node as HTMLElement;
          if (element.classList?.contains("christmas-arrival")) {
            log.arrivals += 1;
            log.states.push([element.dataset.arrivalCinema ?? "none", performance.now()]);
          }
          if (element.classList?.contains("xc-root")) {
            log.cinemaRoots += 1;
            log.startedAt = performance.now();
          }
        }
        for (const node of record.removedNodes) {
          const element = node as HTMLElement;
          if (element.classList?.contains("christmas-arrival")) log.removedAt = performance.now();
          if (element.classList?.contains("xc-root")) log.cinemaRemovedAt = performance.now();
        }
        if (record.attributeName === "data-arrival-cinema") log.states.push([(record.target as HTMLElement).dataset.arrivalCinema ?? "none", performance.now()]);
        if (record.attributeName === "data-christmas-beat") log.beatTimes.push([(record.target as HTMLElement).dataset.christmasBeat ?? "", (performance.now() - log.startedAt) / 1000]);
      }
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-arrival-cinema", "data-christmas-beat"] });
    requestAnimationFrame(sample);
  });
}
const cinemaLog = (page: Page) => page.evaluate(() => (window as unknown as { __cinema: CinemaLog }).__cinema) as Promise<CinemaLog>;

/** Waits, frame by frame, until the film shows the given beat (beats can be shorter than expect's polling steps). */
const waitBeat = (page: Page, beat: (typeof BEATS)[number]) =>
  page.waitForFunction(name => document.querySelector<HTMLElement>(".xc-root")?.dataset.christmasBeat === name, beat, { polling: "raf", timeout: 12_000 });

/** Requests for intro assets, Santa shots, the cinematic module, GSAP, media and the real order API. */
function trackTraffic(page: Page) {
  const traffic = { introAssets: [] as string[], santa: [] as string[], cinema: [] as string[], gsap: [] as string[], media: [] as string[], api: [] as string[] };
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && /\/(?:intro-assets\/|starvie-tagline-2027)/.test(url.pathname)) traffic.introAssets.push(url.pathname);
    if (isSanta(url)) traffic.santa.push(url.pathname);
    if (isCinemaModule(url)) traffic.cinema.push(url.pathname);
    if (isGsap(url)) traffic.gsap.push(url.pathname);
    if (request.resourceType() === "media") traffic.media.push(url.href);
    if (url.hostname === "api.real-step.com.ar") traffic.api.push(url.href);
  });
  return traffic;
}

/** Holds the cinematic module request until the returned release; it then loads normally and the route is removed. */
async function holdCinema(page: Page) {
  let release!: () => void;
  const released = new Promise<void>(resolve => { release = resolve; });
  const held: Promise<void>[] = [];
  await page.route(isCinemaModule, (route: Route) => {
    const pending = released.then(() => route.continue()).catch(() => {});
    held.push(pending);
    return pending;
  });
  return async () => {
    release();
    await Promise.all(held);
    await page.unroute(isCinemaModule);
  };
}

/** Uniform scale of a GSAP transform string (1 when it has none). */
const scaleOf = (transform: string) => Number(/scale\(([\d.]+)/.exec(transform)?.[1] ?? 1);

const app = (page: Page) => page.locator(".catalog-app");
const arrival = (page: Page) => page.locator(".christmas-arrival");

test("Frozen Star plays its four beats in 3.8 s, holds the official lockup at least 1.2 s and fades softly onto the catalog", async ({ page }) => {
  // The film is sampled frame by frame on a controlled browser clock, at a fixed 60 fps cadence: Playwright's clock
  // holds document time while the page loads, then runs it in animation frames of 16 ms, so GSAP's ticker, the shell's
  // timers (decision, watchdog) and the per-frame sampler all see one consistent clock. Every frame is a real
  // requestAnimationFrame callback in Chromium; only how many the machine can paint per second no longer matters
  // (software-rendered headless frames take 65–400 ms under load, which once left only 34 frames in the film).
  await page.clock.install({ time: FILM_CLOCK });
  await page.clock.pauseAt(FILM_CLOCK + 1);
  const traffic = trackTraffic(page);
  await recordCinema(page);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(page.locator(".xc-root")).toBeAttached();
  await page.clock.runFor(FILM_RUN_MS);
  await expect(arrival(page)).toHaveCount(0);
  // Back to natural time for the catalog checks below.
  await page.clock.resume();
  const log = await cinemaLog(page);
  test.info().annotations.push({ type: "gsap-modules", description: [...traffic.cinema, ...traffic.gsap].join(", ") });

  // One arrival, decided before any logo shows: pending, then playing; never the fallback crest.
  expect(log.arrivals).toBe(1);
  expect(log.cinemaRoots).toBe(1);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "playing"]);
  expect(log.crestSeen).toBe(false);
  // Real GSAP (registered once, version pinned) drove the timeline.
  expect(await page.evaluate(() => (window as unknown as { gsapVersions?: string[] }).gsapVersions)).toEqual(["3.15.1"]);
  expect(traffic.cinema).toHaveLength(1);
  expect(traffic.gsap).toHaveLength(1);

  const samples = log.samples;
  expect(samples.length).toBeGreaterThan(40);
  // Beats appear in story order near 0, 0.85, 1.4 and 2.3 s.
  const order = samples.map(sample => BEATS.indexOf(sample.beat as (typeof BEATS)[number]));
  expect(order.every((beat, index) => beat >= 0 && (index === 0 || beat >= order[index - 1]))).toBe(true);
  // Beat changes are timed when GSAP's update makes them: a sampling frame can run before GSAP's in the
  // same animation frame and would see the previous beat (software-rendered headless frames run 65–400 ms).
  expect(log.beatTimes.map(([beat]) => beat)).toEqual(BEATS.slice(1));
  BEATS.forEach((beat, index) => {
    const start = index ? log.beatTimes[index - 1][1] : samples.find(sample => sample.beat === beat)?.t;
    expect(start, beat).toBeDefined();
    // Never early (the film may not skip its opening), at most a few frames late.
    expect(start!, `${beat} starts at ${start}`).toBeGreaterThanOrEqual(BEAT_AT[index] - 0.03);
    expect(start!, `${beat} starts at ${start}`).toBeLessThanOrEqual(BEAT_AT[index] + 0.2);
  });

  // A continuous film, not a slideshow: the camera moves through every beat and the only images are official.
  BEATS.forEach((beat, index) => {
    const end = BEAT_AT[index + 1] ?? CINEMA_S;
    const inside = samples.filter(sample => sample.t > BEAT_AT[index] + 0.05 && sample.t < end - 0.05);
    expect(inside.length, beat).toBeGreaterThan(3);
    expect(new Set(inside.map(sample => sample.world)).size, `${beat} camera`).toBeGreaterThan(2);
  });
  for (const sample of samples) {
    expect(sample.imgs, `images at ${sample.t}`).toHaveLength(3);
    expect(sample.imgs.filter(src => OFFICIAL_LOGO.test(new URL(src).pathname)), `official logo at ${sample.t}`).toHaveLength(2);
    expect(sample.imgs.filter(src => TAGLINE.test(src.startsWith("data:") ? src : new URL(src).pathname)), `tagline at ${sample.t}`).toHaveLength(1);
    expect(sample.taglineSize).toEqual(TAGLINE_SIZE);
    expect(sample.canvases).toBe(2);
  }

  // Appearance and activation: the frozen star emerges and holds; the red star stays under the ice.
  const frozen = samples.filter(sample => sample.t < BEAT_AT[2] - 0.02);
  expect(new Set(frozen.filter(sample => sample.t < BEAT_AT[1]).map(sample => sample.starTransform)).size).toBeGreaterThan(2);
  expect(Math.max(...frozen.filter(sample => sample.t > 0.6 && sample.t < BEAT_AT[1]).map(sample => sample.star))).toBeGreaterThanOrEqual(0.9);
  for (const sample of frozen) {
    expect(sample.ice, `ice at ${sample.t}`).toBe(1);
    expect(sample.red, `red star at ${sample.t}`).toBe(0);
  }
  // Breakthrough: the ice canvas hands over to the shards and the official red star is revealed.
  // (The film may run a few frames behind the wall clock, as the beat starts allow.)
  const broken = samples.filter(sample => sample.t > BEAT_AT[2] + 0.15 && sample.t < BEAT_AT[3] - 0.02);
  expect(broken.length).toBeGreaterThan(3);
  for (const sample of broken) expect([sample.ice, sample.red, sample.star], `rupture at ${sample.t}`).toEqual([0, 1, 1]);

  // The official lockup only arrives once the rupture has settled.
  for (const sample of samples.filter(sample => sample.t < BEAT_AT[2] + 0.45)) expect([sample.wordmark, sample.tagline], `lockup at ${sample.t}`).toEqual([0, 0]);
  // Then the complete lockup (star, wordmark, tagline) is fully visible, uninterrupted, for at least 1.2 s.
  const full = (sample: Sample) => sample.star === 1 && sample.wordmark === 1 && sample.tagline === 1 && sample.root === 1;
  const firstFull = samples.findIndex(sample => sample.t > BEAT_AT[2] && full(sample));
  expect(firstFull, "lockup fully visible").toBeGreaterThan(0);
  let lastFull = firstFull;
  while (lastFull + 1 < samples.length && full(samples[lastFull + 1])) lastFull += 1;
  const held = samples.slice(firstFull, lastFull + 1);
  const after = samples[lastFull + 1];
  expect(samples[firstFull].t, `lockup complete at ${samples[firstFull].t}`).toBeLessThanOrEqual(LOCKUP_BY_S + 0.2);
  expect(held.at(-1)!.t, `lockup held until ${held.at(-1)!.t}`).toBeGreaterThanOrEqual(HOLD_UNTIL_S - 0.07);
  expect(after, "the film fades after the hold").toBeTruthy();
  expect(after.t - samples[firstFull].t, `lockup held ${after.t - samples[firstFull].t}s`).toBeGreaterThanOrEqual(HOLD_MIN_S);
  // The travelling official star lands on the lockup's own star box.
  for (const { crop, lockup, t } of held) {
    expect(Math.abs(crop[0] - lockup[0]), `star x at ${t}`).toBeLessThan(lockup[2] * 0.015);
    expect(Math.abs(crop[3] / lockup[3] - 1), `star size at ${t}`).toBeLessThan(0.03);
  }
  // While it holds, snow and particles keep moving and the camera pushes in very slightly.
  const signatures = held.map(sample => sample.fx).filter(Boolean);
  expect(signatures.length, "particle canvas samples").toBeGreaterThanOrEqual(3);
  expect(new Set(signatures).size, "particle canvas changes").toBe(signatures.length);
  const scales = held.filter(sample => sample.t >= LOCKUP_BY_S).map(sample => scaleOf(sample.world));
  scales.forEach((scale, index) => expect(scale, `camera at hold frame ${index}`).toBeGreaterThanOrEqual(index ? scales[index - 1] - 1e-4 : 0.995));
  expect(scales.at(-1)! - scales[0], "subtle push").toBeGreaterThan(0.004);
  expect(Math.max(...scales), "subtle push").toBeLessThan(1.04);

  // The shell is clear while it plays, so the closing fade reveals the catalog itself.
  for (const sample of samples) expect(sample.shell).toBe("none|rgba(0, 0, 0, 0)|none");
  // A soft fade from 3.55 s to the end: monotonic, never a cut from a visible frame to removal.
  const fading = samples.slice(lastFull + 1);
  expect(fading.length, "fade frames").toBeGreaterThan(1);
  fading.forEach((sample, index) => {
    expect(sample.t, `fade starts at ${sample.t}`).toBeGreaterThanOrEqual(HOLD_UNTIL_S - 0.03);
    expect(sample.root, `root at ${sample.t}`).toBeLessThanOrEqual(index ? fading[index - 1].root + 1e-3 : 1);
  });
  expect(fading.at(-1)!.root, `last visible frame at ${fading.at(-1)!.t}`).toBeLessThan(0.4);
  // Removal comes from the timeline's completion, not from an earlier timer.
  const total = (log.removedAt - log.startedAt) / 1000;
  expect(total, `cinematic lasted ${total}s`).toBeGreaterThanOrEqual(CINEMA_S - 0.03);
  expect(total, `cinematic lasted ${total}s`).toBeLessThanOrEqual(CINEMA_S + 0.35);

  // The film fetches no image of its own beyond the official logo (the tagline ships inline); no Santa shot, media or order traffic.
  expect(traffic.introAssets).toEqual([]);
  expect(traffic.santa).toEqual([]);
  expect(traffic.media).toEqual([]);
  expect(traffic.api).toEqual([]);

  // The native catalog is back and its controls work.
  await expect(app(page)).toHaveClass(/cover-ready/);
  await expect(page.locator('.catalog-leaf[data-book-index="0"]')).toBeVisible();
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click();
  await expect(app(page)).not.toHaveClass(/cover-active/);
});

test("a slow frame build cannot let the closing watchdog cut the film before its timeline completes", async ({ page }) => {
  await recordCinema(page);
  // The cinematic's first pixel read (its frost probe, while it builds its sprites) stalls the main thread 900 ms.
  await page.addInitScript(() => {
    const read = CanvasRenderingContext2D.prototype.getImageData;
    let stalled = false;
    CanvasRenderingContext2D.prototype.getImageData = function (...args: Parameters<typeof read>) {
      if (!stalled) {
        stalled = true;
        const until = performance.now() + 900;
        while (performance.now() < until) { /* stall */ }
      }
      return read.apply(this, args);
    };
  });
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(page.locator(".xc-root")).toBeAttached();
  await expect(arrival(page)).toHaveCount(0, { timeout: 15_000 });
  const log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "playing"]);
  const total = (log.removedAt - log.startedAt) / 1000;
  expect(total, `cinematic lasted ${total}s`).toBeGreaterThanOrEqual(CINEMA_S - 0.03);
  const last = log.samples.at(-1)!;
  expect([last.beat, last.root < 0.4], `last frame at ${last.t}: ${last.beat}, root ${last.root}`).toEqual(["resolve", true]);
  await expect(app(page)).toHaveClass(/cover-ready/);
});

test("a failing cinematic module or GSAP keeps the original 1.7 s logo arrival, never the cinematic", async ({ page }) => {
  const traffic = trackTraffic(page);
  await recordCinema(page);
  for (const reject of ["module 404", "module abort", "gsap abort"] as const) {
    const matcher = reject === "gsap abort" ? isGsap : isCinemaModule;
    await page.route(matcher, route => (reject === "module 404" ? route.fulfill({ status: 404, body: "" }) : route.abort()));
    await page.goto("/?christmas=1", { waitUntil: "commit" });
    await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "fallback");
    await expect(arrival(page).locator(".christmas-arrival__crest img")).toBeVisible();
    await expect(arrival(page)).toHaveCount(0);
    const log = await cinemaLog(page);
    expect(log.states.map(([state]) => state), reject).toEqual(["pending", "fallback"]);
    expect(log.cinemaRoots, reject).toBe(0);
    expect(log.crestSeen, reject).toBe(true);
    expect(log.removedAt, reject).toBeLessThan(LOGO_MS + 120);
    await expect(app(page)).toHaveClass(/cover-ready/);
    await page.unroute(matcher);
  }
  expect(traffic.santa).toEqual([]);
  expect(traffic.media).toEqual([]);
  expect(traffic.api).toEqual([]);
});

test("a slow cinematic falls back to the logo in time, and never launches late", async ({ page }) => {
  await recordCinema(page);
  const release = await holdCinema(page);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "fallback");
  await expect(arrival(page)).toHaveCount(0);
  await release();
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 800)));
  const log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "fallback"]);
  expect(log.cinemaRoots).toBe(0);
  expect(log.removedAt).toBeLessThan(LOGO_MS + 120);
  expect(log.arrivals).toBe(1);
});

test("a start that outruns the queued 1 s decision timer, after a main-thread stall, still keeps the logo fallback", async ({ page }) => {
  await recordCinema(page);
  // Every decode settles at ~0.9 s of document time; the first then blocks the main thread until 1.15 s,
  // so the loader's continuation (and its start request) runs before the overdue 1 s timer can fire.
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function () {
      return decode.call(this)
        .then(() => new Promise(resolve => setTimeout(resolve, Math.max(0, 900 - performance.now()))))
        .then(() => { while (performance.now() < 1150) { /* stall */ } });
    };
  });
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveCount(0);
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 800)));
  const log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "fallback"]);
  expect(log.cinemaRoots).toBe(0);
  expect(log.crestSeen).toBe(true);
  // The original absolute 1.7 s document deadline still ends it.
  expect(log.removedAt).toBeLessThan(LOGO_MS + 120);
  expect(log.arrivals).toBe(1);
});

test("reduced motion and Christmas Mode off never fetch the cinematic; switching to reduced motion ends it for good", async ({ page }) => {
  const traffic = trackTraffic(page);
  await recordCinema(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?christmas=1");
  await expect(app(page)).toHaveClass(/cover-ready/);
  await expect(arrival(page)).toHaveCount(0);
  await page.goto("/?christmas=0");
  await expect(app(page)).toHaveClass(/cover-ready/);
  await expect(arrival(page)).toHaveCount(0);
  expect(traffic.introAssets).toEqual([]);
  expect(traffic.cinema).toEqual([]);
  expect(traffic.gsap).toEqual([]);

  // During startup: the preference wins and the late module never starts the film.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const release = await holdCinema(page);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "pending");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(arrival(page)).toHaveCount(0);
  await release();
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 800)));
  expect((await cinemaLog(page)).cinemaRoots).toBe(0);

  // During a beat: removed at once, not replayed when the preference flips back.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await waitBeat(page, "activation");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reducedAt = await page.evaluate(() => performance.now());
  await expect(arrival(page)).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(arrival(page)).toHaveCount(0);
  const log = await cinemaLog(page);
  expect(log.removedAt).toBeLessThan(reducedAt + 400);
  expect(log.cinemaRemovedAt).toBeGreaterThan(0);
  expect([log.arrivals, log.cinemaRoots]).toEqual([1, 1]);
  expect(traffic.santa).toEqual([]);
  expect(traffic.media).toEqual([]);
  expect(traffic.api).toEqual([]);
});

test("Saltar and Esc end the cinematic during startup and active beats, once, without taking focus", async ({ page }) => {
  await recordCinema(page);
  const skip = page.getByRole("button", { name: "Saltar", exact: true });

  // Startup: the cinematic is still loading.
  const release = await holdCinema(page);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "pending");
  await skip.click();
  await expect(arrival(page)).toHaveCount(0);
  await release();
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 800)));
  expect(await cinemaLog(page)).toMatchObject({ arrivals: 1, cinemaRoots: 0 });

  // Pointer during the activation beat: removed at once, nothing underneath activated.
  await page.reload({ waitUntil: "commit" });
  await waitBeat(page, "activation");
  const clickedAt = await page.evaluate(() => performance.now());
  await skip.click();
  await expect(arrival(page)).toHaveCount(0);
  let log = await cinemaLog(page);
  expect(log.removedAt - clickedAt).toBeLessThan(400);
  expect(log.removedAt - log.startedAt).toBeLessThan(CINEMA_S * 1000 - 300);
  expect(log.cinemaRemovedAt).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(app(page)).toHaveClass(/cover-active/);

  // Esc during the breakthrough beat; native navigation works afterwards and nothing replays.
  await page.reload({ waitUntil: "commit" });
  await waitBeat(page, "breakthrough");
  await page.keyboard.press("Escape");
  await expect(arrival(page)).toHaveCount(0);
  log = await cinemaLog(page);
  expect(log.removedAt - log.startedAt).toBeLessThan(BEAT_AT[3] * 1000 + 400);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await expect(app(page)).toHaveClass(/cover-ready/);
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click();
  await expect(app(page)).not.toHaveClass(/cover-active/);
  log = await cinemaLog(page);
  expect([log.arrivals, log.cinemaRoots]).toEqual([1, 1]);
});

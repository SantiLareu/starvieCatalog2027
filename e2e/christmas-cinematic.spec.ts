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
/** The first beat, drawn in CSS from the arrival's first frame; a film that arrives later continues from its frozen hold. */
const APPEARANCE_S = BEAT_AT[1];
/** Official star box (wall logo 2000x449, star in its left 365 px), its alpha centroid, and the film's camera at the hold. */
const STAR_RATIO = 365 / 449;
const CORE = [0.5046, 0.5036];
const HOLD_EASE = (1 - Math.cos((Math.PI * APPEARANCE_S) / 1.4)) / 2;
const HOLD_CAMERA = { scale: 1 + 0.07 * HOLD_EASE, x: -0.006 * HOLD_EASE };
/** The CSS first beat cross-fades onto the film within this time. */
const HANDOFF_MS = 450;
/** The film lasts 3.8 s: the full lockup holds from about 2.3 s until 3.55 s, then fades onto the catalog. */
const CINEMA_S = 3.8;
const LOCKUP_BY_S = 2.35;
const HOLD_UNTIL_S = 3.55;
const HOLD_MIN_S = 1.2;
/** A cinematic that fails outright ends the arrival by 1.7 s of document time, through the plain dark shell. */
const LOGO_MS = 1700;
/** Latest document time at which Frozen Star may still start: a slow cold first visit plays it, a hung one reveals the catalogue. */
const CINEMA_WAIT_MS = 6000;
/** A slow but healthy cold first visit: the film's module only arrives past the old 1 s decision and 1.7 s deadline. */
const SLOW_READY_MS = 2500;
/** A fallback fades the plain dark shell out within this time; it never paints a logo or the legacy ring. */
const FALLBACK_FADE_MS = 612;
/** Any instant of the campaign: the film's controlled clock starts here (the ?christmas=1 override decides the mode anyway). */
const FILM_CLOCK = Date.UTC(2026, 11, 15, 15);
/** Film plus its 600 ms watchdog margin and a little more: an unfinished film would be cut by the watchdog inside this span. */
const FILM_RUN_MS = CINEMA_S * 1000 + 600 + 400;

type Box = [number, number, number, number];
type Sample = {
  t: number;
  /** What remains visible of the CSS first beat's star (layer, star and shell opacity). */
  css: number;
  cssBox: Box;
  starBox: Box;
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
  /** The legacy arrival's golden ring or sparks were painted at least once. */
  ringSeen: boolean;
  /** Lowest shell opacity while the arrival waited for the film (the dark wait must not fade out on its own). */
  pendingMinOpacity: number;
  states: [string, number][];
  /** Film beat changes, timed by the mutation GSAP's own update makes (not by a sampling frame). */
  beatTimes: [string, number][];
  samples: Sample[];
  /** Document time the arrival was inserted, and every frame while it is on screen: [time, CSS star, film star]. */
  insertedAt: number;
  scene: [number, number, number][];
  /** The CSS first beat's star painted at least once, and on the arrival's first sampled frame it already had a box. */
  cssSeen: boolean;
  firstFrameStar: number;
  /** Film phase (s) at which the film took over, and its effect quality tier and particle budget. */
  filmStart: number;
  quality: string;
  particles: number;
  /** Pixel ratio of the film's effects canvas (backing pixels per CSS pixel). */
  dpr: number;
};

/** Per animation frame, what the visitor sees of the arrival and of the cinematic inside it. */
function recordCinema(page: Page) {
  return page.addInitScript(() => {
    const log = { arrivals: 0, cinemaRoots: 0, startedAt: -1, removedAt: -1, cinemaRemovedAt: -1, crestSeen: false, ringSeen: false, pendingMinOpacity: 1, states: [] as [string, number][], beatTimes: [] as [string, number][], samples: [] as unknown[],
      insertedAt: -1, scene: [] as [number, number, number][], cssSeen: false, firstFrameStar: -1, filmStart: -1, quality: "", particles: -1, dpr: -1 };
    (window as unknown as { __cinema: typeof log }).__cinema = log;
    const opacity = (element: Element | null) => (element ? Number(getComputedStyle(element).opacity) : -1);
    const cssStar = (arrival: HTMLElement | null | undefined) => {
      const layer = arrival?.querySelector(".christmas-arrival__frozen");
      const star = arrival?.querySelector(".christmas-arrival__star");
      if (!arrival || !layer || !star) return 0;
      const style = getComputedStyle(layer);
      if (style.display === "none" || style.visibility === "hidden" || star.getBoundingClientRect().width === 0) return 0;
      return opacity(layer) * opacity(star) * opacity(arrival);
    };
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
      if (arrival) {
        const css = cssStar(arrival);
        if (log.firstFrameStar < 0) log.firstFrameStar = arrival.querySelector(".christmas-arrival__star")?.getBoundingClientRect().width ?? 0;
        if (css > 0.05) log.cssSeen = true;
        const film = arrival.querySelector(".xc-root .xc-star");
        log.scene.push([performance.now(), css, film ? opacity(film) * opacity(arrival.querySelector(".xc-root")) : 0]);
      }
      const crest = arrival?.querySelector<HTMLElement>(".christmas-arrival__crest");
      if (crest && getComputedStyle(crest).visibility === "visible" && crest.getBoundingClientRect().width > 0) log.crestSeen = true;
      for (const ring of arrival?.querySelectorAll(".christmas-arrival__ring, .christmas-arrival__sparks") ?? []) {
        if (getComputedStyle(ring).visibility === "visible" && ring.getBoundingClientRect().width > 0) log.ringSeen = true;
      }
      if (arrival?.dataset.arrivalCinema === "pending") log.pendingMinOpacity = Math.min(log.pendingMinOpacity, opacity(arrival));
      const root = arrival?.querySelector<HTMLElement>(".xc-root");
      if (arrival && root) {
        const shell = getComputedStyle(arrival);
        const t = (performance.now() - log.startedAt) / 1000;
        if (log.filmStart < 0) {
          log.filmStart = Number(root.dataset.christmasStart ?? 0);
          log.quality = root.dataset.christmasQuality ?? "";
          log.particles = Number(root.dataset.christmasParticles ?? -1);
          log.dpr = (root.querySelector<HTMLCanvasElement>(".xc-fx")?.width ?? 0) / Math.max(1, root.clientWidth);
        }
        log.samples.push({
          t,
          css: cssStar(arrival),
          cssBox: box(arrival.querySelector(".christmas-arrival__star")),
          starBox: box(root.querySelector(".xc-star")),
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
            log.insertedAt = performance.now();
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

/** Waits until the page's own document clock reaches `ms`. */
const documentTime = (page: Page, ms: number) => page.waitForFunction(at => performance.now() >= at, ms, { polling: "raf", timeout: ms + 15_000 });

/**
 * Screenshot of what the visitor sees, attached to the report, and the share of its pixels in the legacy ring's hot
 * red/orange. The dark wait shows only the near-black shell, the snow and Saltar.
 */
async function legacyRingPixels(page: Page, name: string) {
  const shot = await page.screenshot();
  await test.info().attach(name, { body: shot, contentType: "image/png" });
  return page.evaluate(async base64 => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.naturalWidth, height: image.naturalHeight });
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let hot = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 180 && data[i + 1] < 140 && data[i + 2] < 120) hot += 1;
    return hot / (data.length / 4);
  }, shot.toString("base64"));
}

/** The film's star box at the end of its appearance beat (its layout, under the camera's push at that instant). */
function heldStarBox(width: number, height: number): Box {
  const portrait = width < height;
  const h = Math.round(Math.min(height * (portrait ? 0.4 : 0.46), (width * 0.62) / STAR_RATIO, 440));
  const w = h * STAR_RATIO;
  const left = width / 2 - CORE[0] * w;
  const top = height * 0.48 - CORE[1] * h;
  const { scale, x } = HOLD_CAMERA;
  return [width / 2 + (left - width / 2) * scale + x * width, height / 2 + (top - height / 2) * scale, w * scale, h * scale];
}

/** Screenshot share of icy (pale blue-white) pixels inside a box, and of the legacy ring's hot red anywhere. */
async function frozenPixels(page: Page, name: string, [left, top, width, height]: Box) {
  const shot = await page.screenshot();
  await test.info().attach(name, { body: shot, contentType: "image/png" });
  return page.evaluate(async ([base64, area]) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.naturalWidth, height: image.naturalHeight });
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const k = image.naturalWidth / innerWidth;
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let icy = 0;
    let inside = 0;
    let hot = 0;
    for (let i = 0; i < data.length; i += 4) {
      const x = (i / 4) % canvas.width / k;
      const y = Math.floor(i / 4 / canvas.width) / k;
      if (data[i] > 180 && data[i + 1] < 140 && data[i + 2] < 120) hot += 1;
      if (x < area[0] || y < area[1] || x > area[0] + area[2] || y > area[1] + area[3]) continue;
      inside += 1;
      if (data[i + 2] > 150 && data[i + 1] > 140 && data[i + 2] >= data[i]) icy += 1;
    }
    return { icy: icy / Math.max(1, inside), hot: hot / (data.length / 4) };
  }, [shot.toString("base64"), [left, top, width, height]] as const);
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
  expect([log.crestSeen, log.ringSeen]).toEqual([false, false]);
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
  // On the scene clock: the film may take over the CSS first beat a little into it, never cut short at the end.
  const total = (log.removedAt - log.startedAt) / 1000 + log.filmStart;
  expect(total, `cinematic lasted ${total}s`).toBeGreaterThanOrEqual(CINEMA_S - 0.03);
  const last = log.samples.at(-1)!;
  expect([last.beat, last.root < 0.4], `last frame at ${last.t}: ${last.beat}, root ${last.root}`).toEqual(["resolve", true]);
  await expect(app(page)).toHaveClass(/cover-ready/);
});

test("Christmas Mode shows the CSS frozen star from the arrival's first frame, before GSAP, the film, the official logo or the page's stylesheets", async ({ page }) => {
  await recordCinema(page);
  const release = await holdCinema(page);
  // The first beat needs none of these: GSAP, the film and the official logo are held (the page's stylesheets fail below).
  let releaseAssets!: () => void;
  const assetsReleased = new Promise<void>(resolve => { releaseAssets = resolve; });
  await page.route(url => isGsap(url) || OFFICIAL_LOGO.test(url.pathname), route => assetsReleased.then(() => route.continue()).catch(() => {}));
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "pending");
  await expect(arrival(page)).toHaveAttribute("data-arrival-scene", "frozen");
  const { insertedAt } = await cinemaLog(page);
  // Once its appearance has played, the star rests exactly where the film's star stands at the end of that beat.
  await documentTime(page, insertedAt + APPEARANCE_S * 1000 + 200);
  const viewport = page.viewportSize()!;
  const expected = heldStarBox(viewport.width, viewport.height);
  const star = (await arrival(page).locator(".christmas-arrival__star").boundingBox())!;
  expect(star, "CSS star").toBeTruthy();
  [star.x, star.y, star.width, star.height].forEach((value, index) => expect(Math.abs(value - expected[index]), `star box ${index}: ${value} vs ${expected[index]}`).toBeLessThan(1.5));
  const pixels = await frozenPixels(page, "frozen star before GSAP, film, logo and stylesheets", expected);
  expect(pixels.icy, "icy star pixels").toBeGreaterThan(0.12);
  expect(pixels.hot, "no legacy ring").toBeLessThan(0.0005);
  await expect(page.getByRole("button", { name: "Saltar", exact: true })).toBeVisible();
  await expect(arrival(page).locator(".christmas-arrival__crest")).toBeHidden();

  const log = await cinemaLog(page);
  expect(log.firstFrameStar, "star laid out on the arrival's first frame").toBeGreaterThan(0);
  const shown = log.scene.find(([, css]) => css > 0.05);
  expect(shown, "the star shows").toBeTruthy();
  expect(shown![0] - log.insertedAt, "fading in from the first frames").toBeLessThan(300);
  expect(log.scene.at(-1)![1], "held star").toBeGreaterThan(0.99);
  expect([log.crestSeen, log.ringSeen, log.cinemaRoots]).toEqual([false, false, 0]);
  // Esc still ends it while nothing has loaded.
  await page.keyboard.press("Escape");
  await expect(arrival(page)).toHaveCount(0);

  // Without the page's stylesheets (the film's own stylesheet, used only by the film, still loads), the arrival and its
  // star keep their critical inline styles: the same geometry inside the arrival, and Saltar.
  const isFilmStyle = (url: URL) => /christmas-?[cC]inematic/.test(url.pathname);
  await page.route(url => url.pathname.endsWith(".css") && !isFilmStyle(url), route => (route.request().resourceType() === "stylesheet" ? route.abort() : route.fallback()));
  await page.reload({ waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-scene", "frozen");
  await documentTime(page, (await cinemaLog(page)).insertedAt + APPEARANCE_S * 1000 + 200);
  const shell = (await arrival(page).boundingBox())!;
  const inShell = heldStarBox(shell.width, shell.height);
  const unstyled = (await arrival(page).locator(".christmas-arrival__star").boundingBox())!;
  [unstyled.x - shell.x, unstyled.y - shell.y, unstyled.width, unstyled.height].forEach((value, index) => expect(Math.abs(value - inShell[index]), `unstyled star box ${index}`).toBeLessThan(1.5));
  await expect(arrival(page)).toHaveCSS("position", "fixed");
  await expect(page.getByRole("button", { name: "Saltar", exact: true })).toHaveCSS("border-radius", "999px");
  await page.keyboard.press("Escape");
  await expect(arrival(page)).toHaveCount(0);
  // Nothing plays late.
  releaseAssets();
  await release();
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 800)));
  expect((await cinemaLog(page)).cinemaRoots).toBe(0);
});

test("a slow cold first visit holds the CSS frozen star, then the film continues from that hold: no replayed appearance, dark frame or jump", async ({ page }) => {
  const traffic = trackTraffic(page);
  await recordCinema(page);
  const release = await holdCinema(page);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "pending");
  // Past the old 1 s decision and the old 1.7 s deadline, the visitor sees the frozen star holding, not a dark wait.
  await documentTime(page, LOGO_MS + 300);
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "pending");
  await expect(arrival(page)).toHaveCSS("opacity", "1");
  await expect(arrival(page).locator(".christmas-arrival__crest")).toBeHidden();
  await expect(arrival(page).locator(".christmas-arrival__star")).toBeVisible();
  await expect(page.getByRole("button", { name: "Saltar", exact: true })).toBeVisible();
  expect(await legacyRingPixels(page, "frozen hold")).toBeLessThan(0.0005);
  await documentTime(page, SLOW_READY_MS);
  await release();
  await expect(page.locator(".xc-root")).toBeAttached();
  await expect(arrival(page)).toHaveCount(0, { timeout: 15_000 });

  const log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "playing"]);
  const playingAt = log.states[1][1];
  expect(playingAt).toBeGreaterThanOrEqual(SLOW_READY_MS);
  expect([log.arrivals, log.cinemaRoots]).toEqual([1, 1]);
  expect([log.crestSeen, log.ringSeen]).toEqual([false, false]);
  expect(log.pendingMinOpacity).toBe(1);
  // The film takes over where the CSS star holds, the end of its appearance beat: it never starts that beat again.
  expect(log.filmStart).toBeCloseTo(APPEARANCE_S, 3);
  const [first] = log.samples;
  expect([first.beat, first.star, first.ice, first.red], "film's first frame").toEqual(["activation", 1, 1, 0]);
  expect(log.samples.some(sample => sample.beat === "appearance"), "replayed appearance").toBe(false);
  expect(log.beatTimes.map(([beat]) => beat)).toEqual(BEATS.slice(2));
  // Handoff frame: the film's star stands exactly on the CSS star, which then cross-fades away quickly.
  first.starBox.forEach((value, index) => expect(Math.abs(value - first.cssBox[index]), `handoff box ${index}`).toBeLessThan(2));
  const cssGone = log.scene.find(([t, css]) => t > playingAt && css === 0);
  expect(cssGone && cssGone[0] - playingAt, "cross-fade").toBeLessThan(HANDOFF_MS);
  // From the held star to the closing fade, every frame shows a whole star: CSS, film, or both cross-fading.
  const held = log.scene.find(([, css]) => css > 0.99)![0];
  const fadeAt = log.startedAt + (HOLD_UNTIL_S - APPEARANCE_S) * 1000;
  for (const [t, css, film] of log.scene.filter(([t]) => t >= held && t < fadeAt - 50)) expect(Math.max(css, film), `star at ${Math.round(t)}`).toBeGreaterThan(0.9);
  // The rest of the film, ended by its own timeline.
  const total = (log.removedAt - log.startedAt) / 1000;
  expect(total, `film lasted ${total}s`).toBeGreaterThanOrEqual(CINEMA_S - APPEARANCE_S - 0.03);
  expect(total, `film lasted ${total}s`).toBeLessThanOrEqual(CINEMA_S - APPEARANCE_S + 0.35);
  const last = log.samples.at(-1)!;
  expect([last.beat, last.root < 0.4], `last frame at ${last.t}: ${last.beat}, root ${last.root}`).toEqual(["resolve", true]);
  expect(traffic.santa).toEqual([]);
  expect(traffic.media).toEqual([]);
  expect(traffic.api).toEqual([]);
  await expect(app(page)).toHaveClass(/cover-ready/);
});

test("the film never shares its frames with the catalogue's first render: it waits for the cover, bounded, while the held star's cold glow keeps breathing", async ({ page }) => {
  await recordCinema(page);
  await page.addInitScript(() => {
    const marks = { coverReady: -1 };
    (window as unknown as { __catalogue: typeof marks }).__catalogue = marks;
    new MutationObserver(() => {
      if (marks.coverReady < 0 && document.querySelector(".catalog-app.cover-ready")) marks.coverReady = performance.now();
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  });
  const coverReadyAt = () => page.evaluate(() => (window as unknown as { __catalogue: { coverReady: number } }).__catalogue.coverReady);
  // The catalogue's cover arrives late, so its first render (the longest main-thread work of a cold visit) would land
  // inside a film that started as soon as it could.
  const isCover = (url: URL) => /\/catalog\/pages\/page-01[^/]*$/.test(url.pathname);
  let releaseCover!: () => void;
  const coverReleased = new Promise<void>(resolve => { releaseCover = resolve; });
  await page.route(isCover, route => coverReleased.then(() => route.continue()).catch(() => {}));
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "pending");
  const { insertedAt } = await cinemaLog(page);
  // Past its appearance the CSS star rests where the film takes it over, but the scene never freezes: its glow breathes.
  await documentTime(page, insertedAt + APPEARANCE_S * 1000 + 150);
  const breathing = await arrival(page).locator(".christmas-arrival__halo").evaluate(halo =>
    halo.getAnimations().some(animation => animation.playState === "running" && animation.effect?.getComputedTiming().iterations === Infinity));
  expect.soft(breathing, "held glow keeps moving").toBe(true);
  await documentTime(page, insertedAt + 1000);
  releaseCover();
  await expect(page.locator(".xc-root")).toBeAttached({ timeout: 15_000 });
  await expect(arrival(page)).toHaveCount(0, { timeout: 15_000 });
  let log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "playing"]);
  const coverAt = await coverReadyAt();
  expect(coverAt, "catalogue cover rendered").toBeGreaterThan(0);
  expect(log.states[1][1], `film starts at ${Math.round(log.states[1][1])} ms, catalogue cover at ${Math.round(coverAt)} ms`).toBeGreaterThanOrEqual(coverAt);
  // Still the approved film, from wherever it took over, ended by its own timeline.
  let total = (log.removedAt - log.startedAt) / 1000 + log.filmStart;
  expect(total, `scene lasted ${total}s`).toBeGreaterThanOrEqual(CINEMA_S - 0.03);
  expect([log.crestSeen, log.ringSeen, log.cinemaRoots]).toEqual([false, false, 1]);

  // A catalogue that never shows its cover only bounds the wait: the film still plays, well before the wait limit.
  await page.unroute(isCover);
  await page.route(isCover, () => new Promise<void>(() => {}));
  await page.reload({ waitUntil: "commit" });
  await expect(page.locator(".xc-root")).toBeAttached({ timeout: 15_000 });
  await expect(arrival(page)).toHaveCount(0, { timeout: 15_000 });
  log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "playing"]);
  expect(log.states[1][1], "bounded wait").toBeLessThan(CINEMA_WAIT_MS - 300);
  expect(await coverReadyAt()).toBe(-1);
  total = (log.removedAt - log.startedAt) / 1000 + log.filmStart;
  expect(total, `scene lasted ${total}s`).toBeGreaterThanOrEqual(CINEMA_S - 0.03);
  expect([log.crestSeen, log.ringSeen]).toEqual([false, false]);
});

test("a film ready during the CSS appearance takes it over at the same phase and keeps the approved 3.8 s from the first frame", async ({ page }) => {
  await recordCinema(page);
  const release = await holdCinema(page);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "pending");
  // The film arrives while the CSS star is still fading in.
  await page.waitForFunction(() => ((window as unknown as { __cinema: CinemaLog }).__cinema.scene.at(-1)?.[1] ?? 0) > 0.2, null, { polling: "raf" });
  await release();
  await expect(arrival(page)).toHaveCount(0, { timeout: 15_000 });
  const log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "playing"]);
  expect(log.filmStart, "film phase at takeover").toBeGreaterThan(0.05);
  expect(log.filmStart, "film phase at takeover").toBeLessThan(APPEARANCE_S);
  const [first] = log.samples;
  expect(first.beat).toBe("appearance");
  // Same phase: the film's star is no fainter than the CSS star a frame earlier (the appearance does not restart).
  const before = log.scene.filter(([t]) => t < log.startedAt).at(-1)!;
  expect(first.star, "film star vs CSS star").toBeGreaterThanOrEqual(before[1] - 0.1);
  // On the scene clock (the CSS star's first frame is 0) beats and end keep the approved timeline.
  expect(log.beatTimes.map(([beat]) => beat)).toEqual(BEATS.slice(1));
  log.beatTimes.forEach(([beat, at], index) => {
    const sceneAt = at + log.filmStart;
    expect(sceneAt, `${beat} at ${sceneAt}`).toBeGreaterThanOrEqual(BEAT_AT[index + 1] - 0.03);
    expect(sceneAt, `${beat} at ${sceneAt}`).toBeLessThanOrEqual(BEAT_AT[index + 1] + 0.2);
  });
  const total = (log.removedAt - log.startedAt) / 1000 + log.filmStart;
  expect(total, `scene lasted ${total}s`).toBeGreaterThanOrEqual(CINEMA_S - 0.03);
  expect(total, `scene lasted ${total}s`).toBeLessThanOrEqual(CINEMA_S + 0.35);
  expect([log.crestSeen, log.ringSeen, log.cinemaRoots]).toEqual([false, false, 1]);
});

test("a constrained device gets the lean effect budget with the same beats, star flight and official lockup", async ({ page }) => {
  // Deterministic capability signals: two cores and 2 GB of memory.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "hardwareConcurrency", { configurable: true, get: () => 2 });
    Object.defineProperty(Navigator.prototype, "deviceMemory", { configurable: true, get: () => 2 });
  });
  await recordCinema(page);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(page.locator(".xc-root")).toBeAttached();
  await expect(arrival(page)).toHaveCount(0, { timeout: 15_000 });
  const log = await cinemaLog(page);
  const compact = page.viewportSize()!.width < 600;
  expect(log.quality).toBe("lean");
  expect(log.particles).toBeGreaterThan(0);
  expect(log.particles).toBeLessThanOrEqual(compact ? 35 : 70);
  expect(log.dpr).toBeLessThanOrEqual(1.5 + 0.01);
  // Same story: beats in order, the official lockup complete with the travelling star on its own box, then the fade.
  const beats = log.samples.map(sample => BEATS.indexOf(sample.beat as (typeof BEATS)[number]));
  expect(beats.every((beat, index) => beat >= 0 && (index === 0 || beat >= beats[index - 1]))).toBe(true);
  const locked = log.samples.filter(sample => sample.star === 1 && sample.wordmark === 1 && sample.tagline === 1 && sample.root === 1);
  expect(locked.length).toBeGreaterThan(3);
  for (const { crop, lockup, imgs, t } of locked) {
    expect(Math.abs(crop[0] - lockup[0]), `star x at ${t}`).toBeLessThan(lockup[2] * 0.015);
    expect(imgs.filter(src => OFFICIAL_LOGO.test(new URL(src).pathname))).toHaveLength(2);
  }
  const total = (log.removedAt - log.startedAt) / 1000 + log.filmStart;
  expect(total, `scene lasted ${total}s`).toBeGreaterThanOrEqual(CINEMA_S - 0.03);
  expect(total, `scene lasted ${total}s`).toBeLessThanOrEqual(CINEMA_S + 0.35);
  await expect(app(page)).toHaveClass(/cover-ready/);
});

test("slow film frames before the rupture thin its particles only, with the same beats, timeline and official lockup", async ({ page }) => {
  // Every animation frame callback costs 45 ms more: a device that cannot hold 30 fps.
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => raf(time => {
      const until = performance.now() + 45;
      while (performance.now() < until) { /* slow frame */ }
      callback(time);
    });
  });
  await recordCinema(page);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(page.locator(".xc-root")).toBeAttached();
  await expect(page.locator(".xc-root")).toHaveAttribute("data-christmas-quality", "lean", { timeout: 15_000 });
  const allocated = Number(await page.locator(".xc-root").getAttribute("data-christmas-particles"));
  const compact = page.viewportSize()!.width < 600;
  expect(allocated).toBeLessThan(compact ? 70 : 140);
  expect(allocated).toBeGreaterThan(compact ? 35 : 70);
  await expect(arrival(page)).toHaveCount(0, { timeout: 15_000 });
  const log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "playing"]);
  expect(log.dpr, "canvas resolution unchanged").toBeGreaterThan(Math.min(2, await page.evaluate(() => devicePixelRatio)) - 0.01);
  const beats = log.samples.map(sample => BEATS.indexOf(sample.beat as (typeof BEATS)[number]));
  expect(beats.every((beat, index) => beat >= 0 && (index === 0 || beat >= beats[index - 1]))).toBe(true);
  expect(log.samples.some(sample => sample.star === 1 && sample.wordmark === 1 && sample.tagline === 1)).toBe(true);
  const total = (log.removedAt - log.startedAt) / 1000 + log.filmStart;
  expect(total, `scene lasted ${total}s`).toBeGreaterThanOrEqual(CINEMA_S - 0.03);
  expect(total, `scene lasted ${total}s`).toBeLessThanOrEqual(CINEMA_S + 0.35);
});

test("a render-blocking stylesheet that arrives late still leads to Frozen Star, never the legacy logo", async ({ page }) => {
  await recordCinema(page);
  // The shell script waits for the head stylesheet, so a slow stylesheet starts it past the old 1 s decision.
  await page.route(url => url.pathname.endsWith(".css"), async route => {
    if (route.request().resourceType() === "stylesheet") await new Promise(resolve => setTimeout(resolve, 1300));
    await route.fallback();
  });
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(page.locator(".xc-root")).toBeAttached({ timeout: CINEMA_WAIT_MS + 3000 });
  await expect(arrival(page)).toHaveCount(0, { timeout: 15_000 });
  const log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "playing"]);
  expect(log.states[0][1], "the shell started late").toBeGreaterThanOrEqual(1000);
  expect([log.arrivals, log.cinemaRoots]).toEqual([1, 1]);
  expect([log.crestSeen, log.ringSeen]).toEqual([false, false]);
  await expect(app(page)).toHaveClass(/cover-ready/);
});

test("a failing cinematic module or GSAP fades the CSS frozen star onto the catalogue by 1.7 s, never the legacy logo", async ({ page }) => {
  const traffic = trackTraffic(page);
  await recordCinema(page);
  for (const reject of ["module 404", "module abort", "gsap abort"] as const) {
    const matcher = reject === "gsap abort" ? isGsap : isCinemaModule;
    await page.route(matcher, route => (reject === "module 404" ? route.fulfill({ status: 404, body: "" }) : route.abort()));
    await page.goto("/?christmas=1", { waitUntil: "commit" });
    await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "fallback");
    await expect(arrival(page).locator(".christmas-arrival__crest")).toBeHidden();
    await expect(arrival(page)).toHaveCount(0);
    const log = await cinemaLog(page);
    expect(log.states.map(([state]) => state), reject).toEqual(["pending", "fallback"]);
    expect(log.cinemaRoots, reject).toBe(0);
    expect([log.crestSeen, log.ringSeen], reject).toEqual([false, false]);
    expect(log.cssSeen, `${reject}: the CSS frozen star showed`).toBe(true);
    expect(log.removedAt, reject).toBeLessThan(LOGO_MS + 120);
    await expect(app(page)).toHaveClass(/cover-ready/);
    await page.unroute(matcher);
  }
  expect(traffic.santa).toEqual([]);
  expect(traffic.media).toEqual([]);
  expect(traffic.api).toEqual([]);
});

test("a hung cinematic reveals the catalogue at the wait limit, never the legacy logo, and never launches late", async ({ page }) => {
  await recordCinema(page);
  const release = await holdCinema(page);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "fallback", { timeout: CINEMA_WAIT_MS + 3000 });
  await expect(arrival(page)).toHaveCount(0);
  await release();
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 800)));
  const log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "fallback"]);
  const fellBackAt = log.states[1][1];
  expect(fellBackAt, `fallback at ${fellBackAt}`).toBeGreaterThanOrEqual(CINEMA_WAIT_MS - 20);
  expect(fellBackAt, `fallback at ${fellBackAt}`).toBeLessThan(CINEMA_WAIT_MS + 400);
  // A soft fade of the dark shell, not a cut and not a long tail.
  expect(log.removedAt - fellBackAt).toBeGreaterThan(FALLBACK_FADE_MS / 2);
  expect(log.removedAt - fellBackAt).toBeLessThan(FALLBACK_FADE_MS + 200);
  expect([log.crestSeen, log.ringSeen]).toEqual([false, false]);
  expect(log.pendingMinOpacity).toBe(1);
  expect([log.arrivals, log.cinemaRoots]).toEqual([1, 0]);
  // The frozen star, not a dark wait, is what held and then faded.
  const lastHeld = log.scene.filter(([t]) => t < fellBackAt).at(-1)!;
  expect(lastHeld[1], "frozen star right before the fallback").toBeGreaterThan(0.99);
  await expect(app(page)).toHaveClass(/cover-ready/);
});

test("a start that outruns the queued wait-limit timer, after a main-thread stall, still falls back without the legacy logo", async ({ page }) => {
  await recordCinema(page);
  // Every decode settles just before the wait limit; the first then blocks the main thread past it,
  // so the loader's continuation (and its start request) runs before the overdue decision timer can fire.
  await page.addInitScript(([settle, stallUntil]) => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function () {
      return decode.call(this)
        .then(() => new Promise(resolve => setTimeout(resolve, Math.max(0, settle - performance.now()))))
        .then(() => { while (performance.now() < stallUntil) { /* stall */ } });
    };
  }, [CINEMA_WAIT_MS - 100, CINEMA_WAIT_MS + 150]);
  await page.goto("/?christmas=1", { waitUntil: "commit" });
  await expect(arrival(page)).toHaveAttribute("data-arrival-cinema", "fallback", { timeout: CINEMA_WAIT_MS + 3000 });
  await expect(arrival(page)).toHaveCount(0);
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 800)));
  const log = await cinemaLog(page);
  expect(log.states.map(([state]) => state)).toEqual(["pending", "fallback"]);
  expect(log.cinemaRoots).toBe(0);
  expect([log.crestSeen, log.ringSeen]).toEqual([false, false]);
  expect(log.removedAt).toBeLessThan(CINEMA_WAIT_MS + 150 + FALLBACK_FADE_MS + 200);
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

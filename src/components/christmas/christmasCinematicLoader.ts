/**
 * Second half of the Christmas intro receipt. The inline script in index.html
 * owns the arrival and its single lifecycle (end, Saltar, Esc, reduced motion,
 * deadlines). Only when the GSAP cinematic may play does it publish
 * `__starvieChristmasCinema`, with the Frozen Star tagline already loading.
 * Otherwise this module does nothing: no GSAP import and no asset request.
 */
type Assets = readonly [tagline: HTMLImageElement];

export type ChristmasCinemaReceipt = {
  /** Frozen Star assets beyond the official logo: the cover's "BREAK THE RULES | 2027" tagline. */
  assets: Assets;
  /** The arrival's official StarVie logo (never shown as a crest): its star freezes and shatters, then the full lockup resolves. */
  logo: HTMLImageElement;
  stage: HTMLElement;
  /** Latest document time (`performance.now()`) at which the film may still start; past it the shell falls back. */
  readyBy: number;
  /**
   * Starts playback only while the arrival is still pending (not skipped, past its wait limit or reduced). `phase`
   * gives, in seconds, where the film takes over the CSS first beat already on screen (capped at its frozen hold);
   * the film calls it once its frames are built, right before its first frame.
   */
  start(play: (finish: () => void, phase: () => number) => () => void, durationMs: number): boolean;
  /** Fades the CSS frozen-star scene onto the catalogue, if the arrival is still pending: no logo, no ring, no late film. */
  fail(): void;
};

declare global {
  interface Window {
    __starvieChristmasCinema?: ChristmasCinemaReceipt;
  }
}

/**
 * The film runs on the main thread, so it never shares its frames with the catalogue's first render (React, the book
 * engine and the cover decode, the longest main-thread tasks of a cold visit): once its frames are built it waits for
 * the catalogue's cover, at most this long, while the CSS frozen star keeps the scene alive on the compositor.
 */
const CATALOGUE_WAIT_MS = 1500;
/** The film starts at least this long before the shell's wait limit, so waiting never turns into a fallback. */
const START_MARGIN_MS = 400;

const live = (receipt: ChristmasCinemaReceipt) => window.__starvieChristmasCinema === receipt;

/** One message task: lets work queued by the catalogue's latest commit run before the film's first frame. */
const nextTask = () => new Promise<void>(resolve => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    resolve();
  };
  channel.port2.postMessage(0);
});

/** Resolves once the catalogue shows its cover, the arrival no longer waits for the film, or `limit` ms pass. */
function catalogueSettled(receipt: ChristmasCinemaReceipt, limit: number) {
  return new Promise<void>(resolve => {
    const ready = () => !live(receipt) || document.querySelector(".catalog-app.cover-ready") !== null;
    if (ready() || limit <= 0) return resolve();
    const observer = new MutationObserver(() => {
      if (ready()) done();
    });
    const timer = window.setTimeout(() => done(), limit);
    function done() {
      observer.disconnect();
      window.clearTimeout(timer);
      resolve();
    }
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  });
}

/**
 * Decodes the logo and tagline while GSAP loads, builds the film's frames in short steps, lets the catalogue's first
 * render pass (bounded), then asks the shell to start. Any failure ends the CSS scene.
 */
export async function loadChristmasCinema(receipt: ChristmasCinemaReceipt) {
  try {
    const [{ prepareChristmasCinematic, CHRISTMAS_CINEMATIC_DURATION_MS }, { gsap }] = await Promise.all([
      import("./christmasCinematic"),
      import("gsap"),
      ...receipt.assets.map(asset => asset.decode()),
      receipt.logo.decode(),
    ]);
    if (!live(receipt)) return;
    const film = await prepareChristmasCinematic(receipt.stage, receipt.logo, receipt.assets[0], () => live(receipt));
    await catalogueSettled(receipt, Math.min(CATALOGUE_WAIT_MS, receipt.readyBy - START_MARGIN_MS - performance.now()));
    await nextTask();
    await nextTask();
    // GSAP's root clock only advances on ticks; without one now, the first frame would credit the time
    // spent building and waiting (up to its 500 ms lag threshold) and skip the opening of the film.
    gsap.ticker.tick();
    if (!receipt.start((finish, phase) => film.play(finish, phase), CHRISTMAS_CINEMATIC_DURATION_MS)) film.dispose();
  } catch {
    receipt.fail();
  }
}

const receipt = typeof window === "undefined" ? undefined : window.__starvieChristmasCinema;
if (receipt) void loadChristmasCinema(receipt);

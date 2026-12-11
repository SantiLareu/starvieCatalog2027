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

/** Decodes the logo and tagline while GSAP loads, then asks the shell to start. Any failure ends the CSS scene. */
export async function loadChristmasCinema(receipt: ChristmasCinemaReceipt) {
  try {
    const [{ playChristmasCinematic, CHRISTMAS_CINEMATIC_DURATION_MS }, { gsap }] = await Promise.all([
      import("./christmasCinematic"),
      import("gsap"),
      ...receipt.assets.map(asset => asset.decode()),
      receipt.logo.decode(),
    ]);
    // GSAP's root clock only advances on ticks; without one now, the first frame would credit the time
    // spent decoding (up to its 500 ms lag threshold) and skip the opening of the appearance beat.
    gsap.ticker.tick();
    receipt.start((finish, phase) => playChristmasCinematic(receipt.stage, receipt.logo, receipt.assets[0], finish, phase), CHRISTMAS_CINEMATIC_DURATION_MS);
  } catch {
    receipt.fail();
  }
}

const receipt = typeof window === "undefined" ? undefined : window.__starvieChristmasCinema;
if (receipt) void loadChristmasCinema(receipt);

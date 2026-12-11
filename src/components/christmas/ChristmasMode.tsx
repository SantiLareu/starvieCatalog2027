import hatUrl from "./assets/santa-hat-velvet.webp";
import "./christmas-mode.css";

// The entry document resolves the flag before first paint, including on refresh.
// Every export below is decoration only: the native catalogue renders unchanged
// around it, and with the flag off nothing here mounts.
export const christmasMode = typeof document !== "undefined" && document.documentElement.dataset.christmasMode === "true";

/** One snowfall for the whole visit: mounted once, never keyed to the page. */
export function ChristmasAtmosphere() {
  return christmasMode ? (
    <div className="christmas-snow christmas-stage-snow" aria-hidden="true"><span /><span /><span /></div>
  ) : null;
}

/** Subtle accumulated snow, pine and warm light in the two outer floor corners, behind the book. */
export function ChristmasStageDecor() {
  return christmasMode ? <div className="christmas-stage-decor" aria-hidden="true"><i /><i /></div> : null;
}

/** Velvet Santa hat resting on the P of PREVENTA. Absolutely positioned: never moves the headline. */
export function ChristmasPresaleHat() {
  return christmasMode ? <img className="christmas-presale-hat" src={hatUrl} alt="" draggable={false} decoding="async" /> : null;
}

/**
 * Upright subtitle under PREVENTA EXCLUSIVA, set in the headline's own type and palette. Out of flow.
 * The leading space keeps a word break after EXCLUSIVA in the text and accessibility tree; it starts
 * the subtitle's own line, so it collapses and paints nothing.
 */
export function ChristmasPresaleSubtitle() {
  return christmasMode ? <em className="christmas-presale-subtitle">{" "}Que este sea tu último año <br />sin una <b>StarVie</b></em> : null;
}

/**
 * Rendered inside the native desktop PREVENTA EXCLUSIVA sign, after its two
 * spans. Both elements are absolutely positioned, so the sign keeps its size.
 */
export function ChristmasPresaleDecor() {
  return christmasMode ? <><ChristmasPresaleHat /><ChristmasPresaleSubtitle /></> : null;
}

/** Low margin strip of the native P1 cover (desktop leaf and mobile cover). */
export function ChristmasCoverEdge() {
  return christmasMode ? <div className="christmas-cover-edge" aria-hidden="true" /> : null;
}

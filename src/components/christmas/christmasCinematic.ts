import { gsap } from "gsap";
import "./christmas-cinematic.css";

/**
 * Frozen Star: the official StarVie star frozen in ice, red energy cracking it from within,
 * the ice shattering, the official lockup resolving and a fade onto the catalog.
 * One continuous GSAP timeline drives the DOM camera and two canvases; nothing is an image sequence.
 */
export const CHRISTMAS_CINEMATIC_DURATION_MS = 3800;

/** Beat starts and the end, in seconds. */
const ACTIVATION = 0.85;
const BREAK = 1.4;
const RESOLVE = 2.3;
const END = CHRISTMAS_CINEMATIC_DURATION_MS / 1000;
/** The star leaves for the lockup once the rupture settles; the full lockup is complete by LOCKED. */
const FLIGHT = 1.75;
const LOCKED = 2.22;
/** The full lockup holds until the closing fade, which ends with the film. */
const FADE = 3.55;
/** Activation pulses: each heartbeat of red energy pushes the cracks one stage further. */
const PULSES = [1, 1.16, 1.29] as const;

/** Official wall logo (2000x449): the star fills its left 365 px; the wordmark starts at 375. */
const LOGO_W = 2000;
const LOGO_H = 449;
const STAR_W = 365;
const STAR_RATIO = STAR_W / LOGO_H;
/** Alpha centroid of the official star, as a fraction of its box. */
const CORE_X = 0.5046;
const CORE_Y = 0.5036;
/** Star tips (fractions of the star box), measured from the asset: top, right, bottom, left. */
const TIPS = [[0.699, 0.004], [0.992, 0.601], [0.301, 0.991], [0.005, 0.414]] as const;

const PARTICLE_FIELDS = 10;
const GLITTER = 0;
const EMBER = 1;
const SHATTER = 2;
const SPARK = 3;
const DUST = 4;
const SNOW = 5;
const KIND_SHARE = [0.14, 0.16, 0.26, 0.16, 0.1, 0.18];
/**
 * Effect quality only, never the story, timing, trajectory or logo. A device that reports at most 2 cores or 2 GB, or
 * asks to save data, renders the canvases at no more than LEAN_DPR and allocates half the particles. Any other device is
 * measured on the film's own frames before the rupture: if its median frame takes longer than SLOW_FRAME_MS, the
 * rupture's shatter, sparks and dust (none on screen yet) are drawn at half density.
 */
const LEAN_DPR = 1.5;
const SLOW_FRAME_MS = 34;

type Ctx = CanvasRenderingContext2D;
type Shard = { sprite: HTMLCanvasElement; left: number; top: number; px: number; py: number; dx: number; dy: number; dist: number; spin: number; grow: number; delay: number; life: number };
type Crack = { points: Float32Array; from: number; to: number };

/** Deterministic PRNG (mulberry32), so every run cracks the same way. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
const span = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));
const easeOut = (p: number) => 1 - (1 - p) * (1 - p) * (1 - p);

export type ChristmasFilm = {
  /**
   * Starts the built film. `phase` gives, in seconds, where the film takes over the first beat already on screen (the
   * arrival's CSS star); it is read right before the first frame and capped at the end of the appearance beat.
   */
  play(onComplete: () => void, phase?: () => number): () => void;
  /** Frees the frames of a film that will never play (skipped, past its wait limit or reduced). */
  dispose(): void;
};

/**
 * Builds Frozen Star's frames in short steps, each a separate task, so the CSS first beat, the catalogue's own start
 * and input keep running between them instead of behind one long build. `alive` is checked at every step: once it is
 * false the build stops (the promise rejects) and nothing is attached.
 */
export async function prepareChristmasCinematic(
  stage: HTMLElement,
  officialLogo: HTMLImageElement,
  tagline: HTMLImageElement,
  alive: () => boolean = () => true,
): Promise<ChristmasFilm> {
  const doc = stage.ownerDocument;
  const view = doc.defaultView ?? window;
  const rand = random(2027);
  const built = view.performance.now();
  const device = view.navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const constrained = (device.hardwareConcurrency || 8) <= 2 || (device.deviceMemory || 8) <= 2 || device.connection?.saveData === true;

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement) => {
    const node = doc.createElement(tag);
    node.className = className;
    parent.appendChild(node);
    return node;
  };
  // Clones keep the caller's nodes untouched.
  const copy = (source: HTMLImageElement, className: string, parent: HTMLElement) => {
    const img = source.cloneNode(false) as HTMLImageElement;
    for (const name of ["id", "class", "style", "width", "height", "hidden", "loading", "fetchpriority"]) img.removeAttribute(name);
    img.className = className;
    img.alt = "";
    img.decoding = "sync";
    img.draggable = false;
    parent.appendChild(img);
    return img;
  };
  const canvas = (width: number, height: number) => {
    const node = doc.createElement("canvas");
    node.width = Math.max(1, Math.round(width));
    node.height = Math.max(1, Math.round(height));
    return node;
  };
  const context = (node: HTMLCanvasElement, settings?: CanvasRenderingContext2DSettings) => {
    const ctx = node.getContext("2d", settings);
    if (!ctx) throw new Error("2D canvas unavailable");
    return ctx;
  };
  // A message task, not a timer: it yields to rendering and other tasks without depending on timer clamping.
  const channel = new MessageChannel();
  const step = () => new Promise<void>((resolve, reject) => {
    channel.port1.onmessage = () => {
      if (alive()) return resolve();
      channel.port1.close();
      reject(new Error("Frozen Star cancelled"));
    };
    channel.port2.postMessage(0);
  });

  // ---------------------------------------------------------------- DOM
  const root = doc.createElement("div");
  root.className = "xc-root";
  root.setAttribute("aria-hidden", "true");
  root.dataset.christmasBeat = "appearance";

  const world = el("div", "xc-world", root);
  const streaks = [0, 1, 2].map(i => el("div", `xc-streak xc-streak-${i}`, world));
  const coldHalo = el("div", "xc-halo xc-halo-cold", world);
  const hotHalo = el("div", "xc-halo xc-halo-hot", world);
  const star = el("div", "xc-star", world);
  const crop = el("div", "xc-star-crop", star);
  const redStar = copy(officialLogo, "xc-star-red", crop);
  const ice = el("canvas", "xc-ice", star);
  const flash = el("div", "xc-flash", world);
  const ring = el("div", "xc-ring", world);
  const fx = el("canvas", "xc-fx", world);
  const lockup = el("div", "xc-lockup", world);
  const wordmark = copy(officialLogo, "xc-wordmark", lockup);
  const line = copy(tagline, "xc-tagline", lockup);
  const glint = el("div", "xc-glint", lockup);
  const glintBar = el("i", "", glint);
  const logoMask = `url("${officialLogo.currentSrc || officialLogo.src}")`;
  glint.style.setProperty("-webkit-mask-image", logoMask);
  glint.style.setProperty("mask-image", logoMask);

  // ---------------------------------------------------------------- layout
  const dpr = Math.min(constrained ? LEAN_DPR : 2, view.devicePixelRatio || 1);
  let vw = 1;
  let vh = 1;
  let starW = 1;
  let starH = 1;
  let starX = 0;
  let starY = 0;
  let coreX = 0;
  let coreY = 0;
  let pad = 0;
  let lockW = 1;
  let lockH = 1;
  let lockX = 0;
  let lockY = 0;

  const resize = (node: HTMLCanvasElement, width: number, height: number) => {
    const w = Math.round(width);
    const h = Math.round(height);
    if (node.width !== w) node.width = w;
    if (node.height !== h) node.height = h;
  };

  const layout = () => {
    // The root is attached only after the sprites are built; until then its stage gives the frame.
    vw = root.clientWidth || stage.clientWidth || view.innerWidth;
    vh = root.clientHeight || stage.clientHeight || view.innerHeight;
    const portrait = vw < vh;
    starH = Math.round(Math.min(vh * (portrait ? 0.4 : 0.46), (vw * 0.62) / STAR_RATIO, 440));
    starW = starH * STAR_RATIO;
    coreX = vw / 2;
    coreY = vh * 0.48;
    starX = coreX - CORE_X * starW;
    starY = coreY - CORE_Y * starH;
    pad = Math.round(starH * 0.22);
    lockW = Math.min(vw * (portrait ? 0.86 : 0.6), 600);
    lockH = (lockW * LOGO_H) / LOGO_W;
    lockX = (vw - lockW) / 2;
    lockY = coreY - lockH * 0.56;

    Object.assign(star.style, { left: `${starX}px`, top: `${starY}px`, width: `${starW}px`, height: `${starH}px` });
    star.style.transformOrigin = `${CORE_X * starW}px ${CORE_Y * starH}px`;
    crop.style.transformOrigin = star.style.transformOrigin;
    Object.assign(ice.style, { left: `${-pad}px`, top: `${-pad}px`, width: `${starW + pad * 2}px`, height: `${starH + pad * 2}px` });
    // `play` reframes on the built sprites: a canvas set to its current size would still drop and reallocate its
    // backing store right before the first frame, so only a real change resizes it.
    resize(ice, (starW + pad * 2) * dpr, (starH + pad * 2) * dpr);
    for (const [halo, size] of [[coldHalo, 1.9], [hotHalo, 2.3], [flash, 2.2], [ring, 0.9]] as const) {
      Object.assign(halo.style, { left: `${coreX}px`, top: `${coreY}px`, width: `${starH * size}px`, height: `${starH * size}px` });
    }
    Object.assign(fx.style, { width: `${vw}px`, height: `${vh}px` });
    resize(fx, vw * dpr, vh * dpr);
    Object.assign(lockup.style, { left: `${lockX}px`, top: `${lockY}px`, width: `${lockW}px`, height: `${lockH}px` });
    streaks.forEach((streak, i) => { streak.style.top = `${coreY + starH * [-0.18, 0.3, 0.62][i]}px`; });
  };

  // The star group lands exactly on the lockup's own star box (its pivot is the star core).
  const flyX = () => {
    const s = lockH / starH;
    return lockX - starX - CORE_X * starW * (1 - s);
  };
  const flyY = () => {
    const s = lockH / starH;
    return lockY - starY - CORE_Y * starH * (1 - s);
  };

  layout();
  const compact = Math.min(vw, vh) < 600 || view.matchMedia("(pointer: coarse)").matches;

  // ---------------------------------------------------------------- sprites (built once)
  const sw = Math.round(starW * dpr);
  const sh = Math.round(starH * dpr);
  const sPad = Math.round(pad * dpr);
  const u = sh / 300;

  const alpha = canvas(sw, sh);
  context(alpha).drawImage(officialLogo, 0, 0, STAR_W, LOGO_H, 0, 0, sw, sh);

  const noiseTile = (size: number) => {
    const tile = canvas(size, size);
    const tctx = context(tile);
    const data = tctx.createImageData(size, size);
    for (let i = 0; i < data.data.length; i += 4) {
      const v = 70 + rand() * 185;
      data.data[i] = v;
      data.data[i + 1] = v;
      data.data[i + 2] = Math.min(255, v + 14);
      data.data[i + 3] = 255;
    }
    tctx.putImageData(data, 0, 0);
    return tile;
  };

  await step();
  const iceTexture = canvas(sw, sh);
  {
    const c = context(iceTexture);
    const base = c.createLinearGradient(0, 0, sw, sh);
    base.addColorStop(0, "#f2f9ff");
    base.addColorStop(0.45, "#b8d3e8");
    base.addColorStop(1, "#6f8daa");
    c.fillStyle = base;
    c.fillRect(0, 0, sw, sh);
    c.imageSmoothingEnabled = true;
    c.globalCompositeOperation = "overlay";
    c.globalAlpha = 0.85;
    c.drawImage(noiseTile(28), 0, 0, sw, sh);
    c.globalCompositeOperation = "soft-light";
    c.globalAlpha = 0.7;
    c.drawImage(noiseTile(120), 0, 0, sw, sh);
    // Depth: a colder, darker body toward the core.
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
    const depth = c.createRadialGradient(sw * CORE_X, sh * CORE_Y, 0, sw * CORE_X, sh * CORE_Y, sh * 0.34);
    depth.addColorStop(0, "rgba(54,88,124,0.42)");
    depth.addColorStop(1, "rgba(54,88,124,0)");
    c.fillStyle = depth;
    c.fillRect(0, 0, sw, sh);
    // Frost crystals, long glassy facets and faint internal fractures.
    c.globalCompositeOperation = "screen";
    c.lineCap = "round";
    for (let i = 0; i < 8; i += 1) {
      const x = rand() * sw;
      const y = rand() * sh;
      const a = -0.9 + rand() * 0.5;
      const len = (0.25 + rand() * 0.35) * sh;
      c.strokeStyle = `rgba(255,255,255,${0.22 + rand() * 0.2})`;
      c.lineWidth = (0.8 + rand() * 0.8) * u;
      c.beginPath();
      c.moveTo(x - Math.cos(a) * len / 2, y - Math.sin(a) * len / 2);
      c.lineTo(x + Math.cos(a) * len / 2, y + Math.sin(a) * len / 2);
      c.stroke();
    }
    for (let i = 0; i < 130; i += 1) {
      const x = rand() * sw;
      const y = rand() * sh;
      const a = rand() * Math.PI;
      const len = (0.02 + rand() * 0.08) * sh;
      c.strokeStyle = `rgba(255,255,255,${0.14 + rand() * 0.34})`;
      c.lineWidth = (0.5 + rand() * 1.1) * u;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      c.stroke();
    }
    c.globalCompositeOperation = "source-over";
    for (let i = 0; i < 14; i += 1) {
      let x = rand() * sw;
      let y = rand() * sh;
      c.strokeStyle = `rgba(52,82,112,${0.16 + rand() * 0.16})`;
      c.lineWidth = 0.7 * u;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 4; k += 1) {
        x += (rand() - 0.5) * 0.16 * sh;
        y += (rand() - 0.5) * 0.16 * sh;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    const spec = c.createRadialGradient(sw * 0.42, sh * 0.3, 0, sw * 0.42, sh * 0.3, sw * 0.7);
    spec.addColorStop(0, "rgba(255,255,255,0.55)");
    spec.addColorStop(1, "rgba(255,255,255,0)");
    c.globalCompositeOperation = "screen";
    c.fillStyle = spec;
    c.fillRect(0, 0, sw, sh);
    // Clip to the official star, then a frosted inner rim (inverse-shadow trick).
    c.globalCompositeOperation = "destination-in";
    c.drawImage(alpha, 0, 0);
    const inverse = canvas(sw, sh);
    const ictx = context(inverse);
    ictx.fillRect(0, 0, sw, sh);
    ictx.globalCompositeOperation = "destination-out";
    ictx.drawImage(alpha, 0, 0);
    c.globalCompositeOperation = "source-atop";
    c.shadowColor = "rgba(255,255,255,0.95)";
    c.shadowBlur = 9 * u;
    c.drawImage(inverse, 0, 0);
    c.shadowColor = "rgba(30,60,92,0.5)";
    c.shadowBlur = 26 * u;
    c.drawImage(inverse, 0, 0);
    c.shadowBlur = 0;
    inverse.width = 0;
  }

  await step();
  const hot = canvas(sw, sh);
  {
    const c = context(hot);
    const g = c.createRadialGradient(sw * CORE_X, sh * CORE_Y, 0, sw * CORE_X, sh * CORE_Y, sh * 0.62);
    g.addColorStop(0, "#fff1d6");
    g.addColorStop(0.08, "#ffc08a");
    g.addColorStop(0.22, "#ff4a2e");
    g.addColorStop(0.5, "#e0141f");
    g.addColorStop(1, "#8a0812");
    c.fillStyle = g;
    c.fillRect(0, 0, sw, sh);
    c.globalCompositeOperation = "destination-in";
    c.drawImage(alpha, 0, 0);
  }

  const falloff = canvas(128, 128);
  {
    const c = context(falloff);
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.55, "rgba(255,255,255,0.75)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  }

  const band = canvas(Math.max(8, Math.round(sw * 0.22)), Math.round(sh * 1.8));
  {
    const c = context(band);
    const g = c.createLinearGradient(0, 0, band.width, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,0.75)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, band.width, band.height);
  }

  // Cracks grow from the core toward the four tips, plus shorter random ones and branches.
  const cracks: Crack[] = [];
  {
    const cx = sw * CORE_X;
    const cy = sh * CORE_Y;
    const grow = (x0: number, y0: number, angle: number, length: number, from: number, to: number, branches: number) => {
      const steps = 5 + Math.floor(rand() * 4);
      const points = new Float32Array((steps + 1) * 2);
      points[0] = x0;
      points[1] = y0;
      let x = x0;
      let y = y0;
      let a = angle;
      for (let i = 1; i <= steps; i += 1) {
        a = angle + (rand() - 0.5) * 0.7;
        x += Math.cos(a) * (length / steps);
        y += Math.sin(a) * (length / steps);
        points[i * 2] = x;
        points[i * 2 + 1] = y;
      }
      cracks.push({ points, from, to });
      for (let b = 0; b < branches; b += 1) {
        const at = 1 + Math.floor(rand() * (steps - 1));
        const share = at / steps;
        grow(points[at * 2], points[at * 2 + 1], a + (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.7), length * (0.25 + rand() * 0.25),
          from + (to - from) * share, Math.min(1, to + 0.1), 0);
      }
    };
    for (const [tx, ty] of TIPS) {
      const x0 = cx + (rand() - 0.5) * 0.08 * sh;
      const y0 = cy + (rand() - 0.5) * 0.08 * sh;
      const dx = tx * sw - x0;
      const dy = ty * sh - y0;
      grow(x0, y0, Math.atan2(dy, dx) + (rand() - 0.5) * 0.25, Math.hypot(dx, dy) * (0.7 + rand() * 0.22), rand() * 0.12, 0.74 + rand() * 0.18, 3);
    }
    for (let i = 0; i < 7; i += 1) {
      const a = rand() * Math.PI * 2;
      const r = (0.03 + rand() * 0.12) * sh;
      grow(cx + Math.cos(a) * r, cy + Math.sin(a) * r, a + (rand() - 0.5) * 0.8, sh * (0.1 + rand() * 0.16), 0.12 + rand() * 0.35, 0.7 + rand() * 0.25, 1);
    }
  }

  await step();
  // Frost: cold rim glow and icicles hanging from the arms' undersides, all outside the star.
  const frost = canvas(sw + sPad * 2, sh + sPad * 2);
  {
    const c = context(frost);
    c.shadowColor = "rgba(196,228,255,0.85)";
    c.shadowBlur = 16 * u;
    c.drawImage(iceTexture, sPad, sPad);
    c.shadowColor = "rgba(120,170,220,0.45)";
    c.shadowBlur = 44 * u;
    c.drawImage(iceTexture, sPad, sPad);
    c.shadowBlur = 0;
    // Underside profile from a small alpha copy.
    const probeW = 92;
    const probeH = Math.round((probeW * sh) / sw);
    const probe = canvas(probeW, probeH);
    const pctx = context(probe, { willReadFrequently: true });
    pctx.drawImage(alpha, 0, 0, probeW, probeH);
    const pixels = pctx.getImageData(0, 0, probeW, probeH).data;
    const bottom = (fx0: number) => {
      const col = Math.max(0, Math.min(probeW - 1, Math.round(fx0 * (probeW - 1))));
      for (let row = probeH - 1; row >= 0; row -= 1) if (pixels[(row * probeW + col) * 4 + 3] > 140) return (row / (probeH - 1)) * sh;
      return -1;
    };
    probe.width = 0;
    const columns = [0.06, 0.11, 0.17, 0.22, 0.27, 0.56, 0.63, 0.7, 0.77, 0.84, 0.9, 0.95];
    for (const fx0 of columns) {
      const x = fx0 * sw + (rand() - 0.5) * 0.02 * sw;
      const w = (0.02 + rand() * 0.022) * sw;
      const yl = bottom((x - w / 2) / sw);
      const yr = bottom((x + w / 2) / sw);
      if (yl < 0 || yr < 0 || Math.max(yl, yr) > 0.78 * sh) continue;
      const top = Math.min(yl, yr);
      const length = (0.05 + rand() * 0.11) * sh;
      const tip = Math.max(yl, yr) + length;
      const skew = (rand() - 0.5) * w * 0.5;
      const g = c.createLinearGradient(0, top + sPad, 0, tip + sPad);
      g.addColorStop(0, "rgba(232,246,255,0.95)");
      g.addColorStop(0.55, "rgba(170,206,236,0.75)");
      g.addColorStop(1, "rgba(220,240,255,0.15)");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(sPad + x - w / 2, sPad + yl - 2 * u);
      c.lineTo(sPad + x + w / 2, sPad + yr - 2 * u);
      c.lineTo(sPad + x + skew, sPad + tip);
      c.closePath();
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.7)";
      c.lineWidth = 0.8 * u;
      c.beginPath();
      c.moveTo(sPad + x - w * 0.18, sPad + (yl + yr) / 2);
      c.lineTo(sPad + x + skew * 0.8, sPad + tip - length * 0.2);
      c.stroke();
    }
  }

  // ---------------------------------------------------------------- per-frame star composition
  const scratch = canvas(sw, sh);
  const sc = context(scratch);
  const heat = canvas(sw, sh);
  const hc = context(heat);
  const iceCtx = context(ice);

  const strokeCracks = (c: Ctx, progress: number) => {
    if (progress <= 0) return;
    for (let pass = 0; pass < 3; pass += 1) {
      c.strokeStyle = pass === 0 ? "rgba(255,46,32,0.38)" : pass === 1 ? "rgba(255,112,72,0.85)" : "rgba(255,240,226,0.95)";
      c.lineWidth = (pass === 0 ? 6 : pass === 1 ? 2.2 : 0.9) * u;
      c.lineJoin = "round";
      c.lineCap = "round";
      c.beginPath();
      for (const crack of cracks) {
        const f = clamp01((progress - crack.from) / (crack.to - crack.from));
        if (f <= 0) continue;
        const n = crack.points.length / 2 - 1;
        const reach = f * n;
        const whole = Math.floor(reach);
        const p = crack.points;
        c.moveTo(p[0], p[1]);
        for (let i = 1; i <= whole; i += 1) c.lineTo(p[i * 2], p[i * 2 + 1]);
        if (whole < n) {
          const r = reach - whole;
          c.lineTo(p[whole * 2] + (p[whole * 2 + 2] - p[whole * 2]) * r, p[whole * 2 + 1] + (p[whole * 2 + 3] - p[whole * 2 + 1]) * r);
        }
      }
      c.stroke();
    }
  };

  /** The frozen star at time t: ice, a cold sweep, the inner red energy and its cracks, clipped to the official alpha. */
  const composeStar = (t: number) => {
    sc.globalCompositeOperation = "source-over";
    sc.globalAlpha = 1;
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.clearRect(0, 0, sw, sh);
    sc.drawImage(iceTexture, 0, 0);
    const sweep = span(t, 0.255, 0.925);
    if (sweep > 0 && sweep < 1) {
      sc.globalCompositeOperation = "screen";
      sc.globalAlpha = Math.sin(sweep * Math.PI) * 0.8;
      sc.setTransform(Math.cos(-0.5), Math.sin(-0.5), -Math.sin(-0.5), Math.cos(-0.5), -sw * 0.5 + sweep * sw * 1.9, sh * 0.15);
      sc.drawImage(band, 0, -band.height / 2);
      sc.setTransform(1, 0, 0, 1, 0, 0);
    }
    // Energy is born as a faint glow in the core, throbs in three pulses and only floods the arms just before the rupture.
    const rise = span(t, ACTIVATION - 0.04, BREAK - 0.02);
    let energy = Math.pow(rise, 2.1);
    if (rise > 0) {
      let pulse = 0;
      PULSES.forEach((at, i) => { pulse += Math.exp(-(((t - at) / 0.035) ** 2)) * (0.1 + i * 0.05); });
      energy = Math.min(1, energy + 0.05 * Math.sqrt(rise) + pulse * (0.35 + rise));
    }
    if (t > BREAK - 0.125) energy = Math.min(1, energy * (1 + 0.07 * Math.sin(t * 95)));
    if (energy > 0) {
      hc.globalCompositeOperation = "source-over";
      hc.clearRect(0, 0, sw, sh);
      const radius = (0.05 + energy * 0.9) * sh;
      hc.drawImage(falloff, sw * CORE_X - radius, sh * CORE_Y - radius, radius * 2, radius * 2);
      hc.globalCompositeOperation = "source-in";
      hc.drawImage(hot, 0, 0);
      sc.globalCompositeOperation = "source-over";
      sc.globalAlpha = Math.min(1, 0.1 + energy * 1.25);
      sc.drawImage(heat, 0, 0);
      sc.globalCompositeOperation = "lighter";
      sc.globalAlpha = energy * 0.2;
      sc.drawImage(heat, 0, 0);
    }
    sc.globalAlpha = 1;
    sc.globalCompositeOperation = "source-over";
    // Cracks spread in stages, one per pulse, and reach the tips just before the rupture.
    strokeCracks(sc, 0.3 * easeOut(span(t, PULSES[0] - 0.01, PULSES[0] + 0.09)) + 0.33 * easeOut(span(t, PULSES[1] - 0.01, PULSES[1] + 0.09))
      + 0.37 * easeOut(span(t, PULSES[2] - 0.01, BREAK - 0.01)));
    sc.globalCompositeOperation = "destination-in";
    sc.drawImage(alpha, 0, 0);
    sc.globalCompositeOperation = "source-over";
  };

  await step();
  // Shards are glassy ice lit red from within, carrying the cracks.
  const broken = canvas(sw, sh);
  {
    const c = context(broken);
    c.drawImage(iceTexture, 0, 0);
    c.globalAlpha = 0.3;
    c.drawImage(hot, 0, 0);
    c.globalAlpha = 1;
    strokeCracks(c, 1);
    c.globalCompositeOperation = "destination-in";
    c.drawImage(alpha, 0, 0);
  }

  // Shards: the star box cut along shared jagged radial boundaries, each piece clipped to the official alpha.
  const shards: Shard[] = [];
  {
    const cx = sw * CORE_X;
    const cy = sh * CORE_Y;
    const sectors = 11;
    const far = Math.hypot(sw, sh);
    const bounds = Array.from({ length: sectors }, (_, i) => {
      const a = ((i + (rand() - 0.5) * 0.55) / sectors) * Math.PI * 2;
      const r1 = (0.17 + rand() * 0.12) * sh;
      const rm = (0.34 + rand() * 0.14) * sh;
      const am = a + (rand() - 0.5) * 0.2;
      return [
        cx + Math.cos(a) * r1, cy + Math.sin(a) * r1,
        cx + Math.cos(am) * rm, cy + Math.sin(am) * rm,
        cx + Math.cos(a) * far, cy + Math.sin(a) * far,
      ];
    });
    const pieces: number[][] = [];
    for (let i = 0; i < sectors; i += 1) {
      const a = bounds[i];
      const b = bounds[(i + 1) % sectors];
      pieces.push([cx, cy, a[0], a[1], b[0], b[1]]);
      pieces.push([a[0], a[1], a[2], a[3], a[4], a[5], b[4], b[5], b[2], b[3], b[0], b[1]]);
    }
    for (const poly of pieces) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < poly.length; i += 2) {
        minX = Math.min(minX, poly[i]);
        maxX = Math.max(maxX, poly[i]);
        minY = Math.min(minY, poly[i + 1]);
        maxY = Math.max(maxY, poly[i + 1]);
      }
      minX = Math.max(0, Math.floor(minX) - 2);
      minY = Math.max(0, Math.floor(minY) - 2);
      maxX = Math.min(sw, Math.ceil(maxX) + 2);
      maxY = Math.min(sh, Math.ceil(maxY) + 2);
      if (maxX - minX < 3 || maxY - minY < 3) continue;
      const sprite = canvas(maxX - minX, maxY - minY);
      const c = context(sprite);
      c.translate(-minX, -minY);
      c.beginPath();
      c.moveTo(poly[0], poly[1]);
      for (let i = 2; i < poly.length; i += 2) c.lineTo(poly[i], poly[i + 1]);
      c.closePath();
      c.save();
      c.clip();
      c.drawImage(broken, 0, 0);
      c.restore();
      c.strokeStyle = "rgba(238,250,255,0.85)";
      c.lineWidth = 1.4 * u;
      c.stroke();
      c.globalCompositeOperation = "destination-in";
      c.drawImage(alpha, 0, 0);
      // Pivot: the piece's centre, clamped to the star box.
      let px = 0;
      let py = 0;
      const n = poly.length / 2;
      for (let i = 0; i < poly.length; i += 2) {
        px += Math.min(sw, Math.max(0, poly[i])) / n;
        py += Math.min(sh, Math.max(0, poly[i + 1])) / n;
      }
      const angle = Math.atan2(py - cy, px - cx) + (rand() - 0.5) * 0.5;
      const outer = poly.length > 6;
      shards.push({
        sprite, left: minX, top: minY, px, py, dx: Math.cos(angle), dy: Math.sin(angle),
        dist: outer ? 1.9 + rand() * 1.7 : 0.9 + rand() * 1.1,
        spin: (rand() - 0.5) * (outer ? 6.5 : 4.2),
        grow: rand() * 0.7,
        delay: rand() * 0.06,
        life: 0.75 + rand() * 0.4,
      });
      if (shards.length >= 24) break;
    }
  }
  broken.width = 0;

  await step();
  // ---------------------------------------------------------------- particles (bounded, preallocated)
  const total = (compact ? 70 : 140) / (constrained ? 2 : 1);
  const particles = new Float32Array(total * PARTICLE_FIELDS);
  const kindEnd = [0, 0, 0, 0, 0, 0];
  {
    let index = 0;
    KIND_SHARE.forEach((share, kind) => {
      const count = kind === KIND_SHARE.length - 1 ? total - index : Math.round(total * share);
      for (let k = 0; k < count; k += 1, index += 1) {
        const o = index * PARTICLE_FIELDS;
        const a = rand() * Math.PI * 2;
        const r = rand();
        let t0 = 0;
        let life = 1;
        let x0 = 0;
        let y0 = 0;
        let vx = 0;
        let vy = 0;
        let size = 0.01;
        let drag = 0.01;
        if (kind === GLITTER) {
          t0 = rand() * 1.1; life = 0.5 + rand() * 0.6;
          x0 = Math.cos(a) * (0.15 + r * 0.6); y0 = Math.sin(a) * (0.15 + r * 0.6);
          vx = (rand() - 0.5) * 0.06; vy = -0.02 - rand() * 0.04; size = 0.006 + rand() * 0.008;
        } else if (kind === EMBER) {
          t0 = ACTIVATION + 0.025 + rand() * 0.35; life = 0.45 + rand() * 0.5;
          x0 = Math.cos(a) * r * 0.14; y0 = Math.sin(a) * r * 0.14;
          vx = Math.cos(a) * (0.15 + rand() * 0.35); vy = Math.sin(a) * (0.15 + rand() * 0.35) - 0.22; size = 0.006 + rand() * 0.007; drag = 0.8;
        } else if (kind === SHATTER) {
          t0 = BREAK + rand() * 0.08; life = 0.7 + rand() * 0.55;
          x0 = Math.cos(a) * r * 0.22; y0 = Math.sin(a) * r * 0.22;
          const speed = 1.6 + rand() * 3.8;
          vx = Math.cos(a) * speed; vy = Math.sin(a) * speed; size = 0.008 + rand() * 0.016; drag = 2.2 + rand() * 1.4;
        } else if (kind === SPARK) {
          t0 = BREAK + rand() * 0.12; life = 0.4 + rand() * 0.4;
          x0 = Math.cos(a) * 0.04; y0 = Math.sin(a) * 0.04;
          const speed = 2.4 + rand() * 3.4;
          vx = Math.cos(a) * speed; vy = Math.sin(a) * speed; size = 0.004 + rand() * 0.004; drag = 3;
        } else if (kind === DUST) {
          // Red dust drifts from the rupture through the whole lockup hold.
          t0 = BREAK + 0.12 + rand() * (FADE - BREAK - 0.3); life = 0.8 + rand() * 0.7;
          x0 = (rand() - 0.5) * 2.6; y0 = (rand() - 0.5) * 1.2;
          vx = (rand() - 0.5) * 0.1; vy = -0.06 - rand() * 0.1; size = 0.004 + rand() * 0.005; drag = 0.2;
        } else {
          // Snow: whole-frame positions (fractions of the viewport), two depths, falling for the whole film.
          const near = rand() < 0.3;
          t0 = -0.5; life = END + 1;
          x0 = rand() * 1.1 - 0.05; y0 = rand() * 1.1 - 0.12;
          vx = -0.004 - rand() * 0.01; vy = (near ? 0.07 : 0.025) + rand() * 0.03; size = near ? 2.2 + rand() * 1.4 : 1 + rand() * 0.8; drag = near ? 0.75 : 0.4;
        }
        particles.set([kind, t0, life, x0, y0, vx, vy, size, rand(), drag], o);
      }
      kindEnd[kind] = index;
    });
  }

  // Effect tier: lean from the start on a constrained device; otherwise the film's frame probe may switch it.
  let lean = constrained;
  const fxCtx = context(fx);
  let fxClear = false;

  const drawStar = (t: number) => {
    composeStar(t);
    const k = ice.width / (sw + sPad * 2);
    iceCtx.setTransform(1, 0, 0, 1, 0, 0);
    iceCtx.clearRect(0, 0, ice.width, ice.height);
    iceCtx.setTransform(k, 0, 0, k, 0, 0);
    iceCtx.globalAlpha = 1;
    iceCtx.drawImage(frost, 0, 0);
    iceCtx.drawImage(scratch, sPad, sPad);
  };

  const drawFx = (t: number) => {
    // Snow and particles keep moving until the film's last frame; the root's fade hides them.
    if (t >= END) {
      if (!fxClear) {
        fxCtx.setTransform(1, 0, 0, 1, 0, 0);
        fxCtx.clearRect(0, 0, fx.width, fx.height);
        fxClear = true;
      }
      return;
    }
    fxClear = false;
    const c = fxCtx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, fx.width, fx.height);
    const unit = starH * dpr;
    const ox = coreX * dpr;
    const oy = coreY * dpr;

    // Shards with a short motion trail.
    if (t >= BREAK) {
      const q = (starW / sw) * dpr;
      for (const shard of shards) {
        const age = t - BREAK - shard.delay;
        if (age < 0 || age > shard.life) continue;
        for (let ghost = 2; ghost >= 0; ghost -= 1) {
          const p = clamp01((age - ghost * 0.03) / shard.life);
          const e = easeOut(p);
          const reach = shard.dist * unit * e;
          const x = (starX * dpr) + shard.px * q + shard.dx * reach;
          const y = (starY * dpr) + shard.py * q + shard.dy * reach + 0.5 * unit * p * p;
          const rot = shard.spin * e;
          const s = q * (1 + shard.grow * e);
          const cos = Math.cos(rot) * s;
          const sin = Math.sin(rot) * s;
          c.globalAlpha = (p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3) * (ghost ? 0.36 - ghost * 0.12 : 1);
          c.setTransform(cos, sin, -sin, cos, x, y);
          c.drawImage(shard.sprite, shard.left - shard.px, shard.top - shard.py);
        }
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
    }

    c.globalCompositeOperation = "lighter";
    let start = 0;
    for (let kind = 0; kind < kindEnd.length; kind += 1) {
      const end = kindEnd[kind];
      if (kind === SPARK) {
        c.strokeStyle = "#ff5a3c";
        c.lineCap = "round";
      } else {
        c.fillStyle = kind === GLITTER ? "#e8f4ff" : kind === EMBER ? "#ff7a3a" : kind === SHATTER ? "#dff1ff" : kind === DUST ? "#ff3d3d" : "#f4f8ff";
      }
      if (kind === SNOW) {
        c.globalCompositeOperation = "source-over";
        const fall = t + 0.5;
        for (let i = start; i < end; i += 1) {
          const o = i * PARTICLE_FIELDS;
          const size = particles[o + 7] * dpr;
          c.globalAlpha = particles[o + 9];
          c.fillRect((particles[o + 3] + particles[o + 5] * fall) * fx.width - size / 2, (particles[o + 4] + particles[o + 6] * fall) * fx.height - size / 2, size, size);
        }
        start = end;
        continue;
      }
      const step = lean && kind >= SHATTER ? 2 : 1;
      for (let i = start; i < end; i += step) {
        const o = i * PARTICLE_FIELDS;
        const age = t - particles[o + 1];
        const life = particles[o + 2];
        if (age < 0 || age > life) continue;
        const p = age / life;
        const drag = particles[o + 9];
        const d = (1 - Math.exp(-drag * age)) / drag;
        const fall = kind === SHATTER ? 0.35 * age * age : 0;
        const x = ox + (particles[o + 3] + particles[o + 5] * d) * unit;
        const y = oy + (particles[o + 4] + particles[o + 6] * d + fall) * unit;
        const size = particles[o + 7] * unit;
        if (kind === SPARK) {
          const decay = Math.exp(-drag * age);
          c.globalAlpha = 1 - p;
          c.lineWidth = size;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x - particles[o + 5] * decay * unit * 0.05, y - particles[o + 6] * decay * unit * 0.05);
          c.stroke();
        } else {
          const twinkle = kind === GLITTER ? 0.5 + 0.5 * Math.sin(age * 22 + particles[o + 8] * 6.28) : 1;
          c.globalAlpha = Math.sin(p * Math.PI) * twinkle * (kind === DUST ? 0.7 : 1);
          if (kind === SHATTER) {
            const rot = particles[o + 8] * 6.28 + age * 9;
            const cos = Math.cos(rot);
            const sin = Math.sin(rot);
            c.setTransform(cos, sin, -sin, cos, x, y);
            c.fillRect(-size / 2, -size / 2, size, size * 0.6);
            c.setTransform(1, 0, 0, 1, 0, 0);
          } else {
            c.fillRect(x - size / 2, y - size / 2, size, size);
          }
        }
      }
      start = end;
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  };

  let starDrawn = -1;
  const render = (t: number) => {
    if (t < BREAK) {
      drawStar(t);
      starDrawn = t;
    } else if (starDrawn < BREAK - 0.002) {
      drawStar(BREAK - 0.001);
      starDrawn = BREAK;
    }
    drawFx(t);
  };

  const beatAt = (t: number) => (t < ACTIVATION ? "appearance" : t < BREAK ? "activation" : t < RESOLVE ? "breakthrough" : "resolve");
  const leanParticles = () => total - [SHATTER, SPARK, DUST].reduce((skipped, kind) => skipped + Math.floor((kindEnd[kind] - kindEnd[kind - 1]) / 2), 0);
  try {
    view.performance.measure("starvie:frozen-star-build", { start: built, end: view.performance.now() });
  } catch {
    // A User Timing entry for profiling only; older engines without measure options simply skip it.
  }
  channel.port1.close();

  const release = () => {
    for (const node of [alpha, iceTexture, hot, falloff, band, frost, scratch, heat, ice, fx, ...shards.map(shard => shard.sprite)]) node.width = 0;
  };
  let played = false;

  return {
    dispose() {
      if (!played) release();
    },
    play(onComplete, phase = () => 0) {
      played = true;
      // The viewport may have changed while the frames were built or the film waited: reframe on the same sprites.
      layout();
      // Frames are built: take over the first beat at its shared phase, so nothing already shown plays again.
      const from = Math.min(ACTIVATION, Math.max(0, phase()));
      let beat = beatAt(from);
      root.dataset.christmasBeat = beat;
      root.dataset.christmasStart = from.toFixed(3);
      // Frame probe: intervals between film frames until just before the rupture decide its particle density.
      let probe: number[] | null = lean ? null : [];
      let probedAt = 0;
      root.dataset.christmasQuality = lean ? "lean" : "full";
      root.dataset.christmasParticles = String(total);
      stage.appendChild(root);

      // ---------------------------------------------------------------- timeline
      let disposed = false;

      const tl = gsap.timeline({
        paused: true,
        defaults: { immediateRender: false },
        onUpdate: () => {
          const t = tl.time();
          if (probe) {
            const now = view.performance.now();
            if (probedAt) probe.push(now - probedAt);
            probedAt = now;
            if (t >= BREAK - 0.05) {
              probe.sort((a, b) => a - b);
              lean = probe.length > 0 && probe[probe.length >> 1] > SLOW_FRAME_MS;
              probe = null;
              if (lean) {
                root.dataset.christmasQuality = "lean";
                root.dataset.christmasParticles = String(leanParticles());
              }
            }
          }
          render(t);
          const next = beatAt(t);
          if (next !== beat) {
            beat = next;
            root.dataset.christmasBeat = next;
          }
        },
        onComplete: () => {
          if (disposed) return;
          view.removeEventListener("resize", onResize);
          onComplete();
        },
      });

      tl.addLabel("appearance", 0).addLabel("activation", ACTIVATION).addLabel("breakthrough", BREAK).addLabel("resolve", RESOLVE);

      // Camera: slow push in, a harder kick and shake on the rupture, a settle for the logo,
      // then a very subtle push through the hold and the closing fade.
      tl.fromTo(world, { scale: 1, x: 0 }, { scale: 1.07, x: () => -vw * 0.006, duration: BREAK, ease: "sine.inOut", immediateRender: true }, 0)
        .to(world, { scale: 1.13, duration: 0.09, ease: "power2.out" }, BREAK)
        .to(world, { keyframes: [{ x: () => vw * 0.008, y: () => -vh * 0.007, duration: 0.045 }, { x: () => -vw * 0.006, y: () => vh * 0.005, duration: 0.045 }, { x: () => vw * 0.003, y: () => -vh * 0.003, duration: 0.05 }, { x: 0, y: 0, duration: 0.08 }], ease: "none" }, BREAK)
        .to(world, { scale: 1, duration: LOCKED - BREAK - 0.32, ease: "expo.out" }, BREAK + 0.32)
        .to(world, { scale: 1.024, duration: END - LOCKED, ease: "sine.in" }, LOCKED);

      // 0 – 0.85: the frozen star emerges from the dark.
      tl.fromTo(star, { opacity: 0, scale: 0.82, rotation: -7, y: () => starH * 0.04 }, { opacity: 1, scale: 1, rotation: 0, y: 0, duration: ACTIVATION, ease: "power3.out", immediateRender: true }, 0)
        .fromTo(coldHalo, { opacity: 0, scale: 0.7 }, { opacity: 0.85, scale: 1, duration: 0.765, ease: "sine.out", immediateRender: true }, 0.04)
        .to(coldHalo, { opacity: 0, scale: 1.15, duration: 0.425, ease: "sine.in" }, 0.95);

      // 0.85 – 1.4: red energy wakes inside in pulses, light streaks gather, the ice trembles on each stage.
      tl.fromTo(hotHalo, { opacity: 0, scale: 0.5 }, { opacity: 0.75, scale: 0.95, duration: BREAK - ACTIVATION, ease: "power2.in", immediateRender: true }, ACTIVATION)
        .to(ice, { keyframes: [{ x: 0.8, duration: 0.015 }, { x: -0.7, duration: 0.015 }, { x: 0, duration: 0.02 }], ease: "none" }, PULSES[1])
        .to(ice, { keyframes: [{ x: 1.6, duration: 0.015 }, { x: -1.4, duration: 0.015 }, { x: 1.2, duration: 0.015 }, { x: -1.8, duration: 0.015 }, { x: 1.4, duration: 0.015 }, { x: -1, duration: 0.015 }, { x: 1.6, duration: 0.015 }, { x: 0, duration: 0.02 }], ease: "none" }, BREAK - 0.125);

      const streakAngle = [-9, 6, -3];
      streaks.forEach((streak, i) => {
        tl.fromTo(streak, { rotation: streakAngle[i], xPercent: -18 + i * 6, opacity: 0, scaleY: 0.6 },
          { xPercent: -4 + i * 3, opacity: 0.35 + i * 0.08, duration: BREAK - ACTIVATION - i * 0.05, ease: "sine.in", immediateRender: true }, ACTIVATION + i * 0.05)
          .to(streak, { xPercent: 16 - i * 4, opacity: 1, scaleY: 1.35, duration: 0.18, ease: "power3.out" }, BREAK)
          .to(streak, { xPercent: 28 - i * 6, opacity: i === 1 ? 0.55 : 0.12, scaleY: 0.8, duration: 0.7, ease: "power1.out" }, BREAK + 0.18);
      });

      // 1.4 – 1.75: rupture. The ice canvas hands over to the shards; the official red star is revealed.
      tl.set(ice, { opacity: 0 }, BREAK)
        .set(redStar, { opacity: 1 }, BREAK)
        .fromTo(crop, { scale: 1.2 }, { scale: 1, duration: 0.65, ease: "expo.out" }, BREAK)
        .fromTo(flash, { opacity: 0.95, scale: 0.25 }, { opacity: 0, scale: 1.45, duration: 0.6, ease: "power2.out" }, BREAK)
        .fromTo(ring, { opacity: 0.9, scale: 0.3 }, { opacity: 0, scale: 3.8, duration: 0.7, ease: "expo.out" }, BREAK + 0.01)
        .to(hotHalo, { opacity: 1, scale: 1.2, duration: 0.1, ease: "power2.out" }, BREAK)
        .to(hotHalo, { opacity: 0.45, scale: 0.9, duration: 0.55, ease: "power2.out" }, BREAK + 0.1)
        .to(hotHalo, { opacity: 0, duration: 0.35, ease: "sine.in" }, FLIGHT + 0.3);

      // 1.75 – 2.22: the star travels into the official lockup; wordmark and tagline complete it.
      // From LOCKED the full lockup holds (a light sweep crosses it) until the soft closing fade.
      tl.to(star, { x: flyX, y: flyY, scale: () => lockH / starH, duration: LOCKED - 0.02 - FLIGHT, ease: "power3.inOut" }, FLIGHT)
        .fromTo(wordmark, { opacity: 0, xPercent: -5 }, { opacity: 1, xPercent: 0, duration: 0.3, ease: "power3.out" }, FLIGHT + 0.13)
        .fromTo(line, { opacity: 0, y: () => lockH * 0.08 }, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" }, LOCKED - 0.25)
        .fromTo(glintBar, { xPercent: -120, opacity: 0.9 }, { xPercent: 640, opacity: 0.9, duration: 0.5, ease: "power2.inOut" }, LOCKED - 0.05)
        .set(glintBar, { opacity: 0 }, LOCKED + 0.47)
        .fromTo(root, { opacity: 1 }, { opacity: 0, duration: END - FADE, ease: "sine.inOut" }, FADE);

      // Orientation / viewport change: reframe and keep the playhead.
      function onResize() {
        if (disposed) return;
        const time = tl.time();
        tl.pause();
        tl.time(0, true);
        layout();
        starDrawn = -1;
        tl.invalidate();
        tl.time(time, true);
        render(time);
        tl.play();
      }

      render(from);
      view.addEventListener("resize", onResize);
      // Building the sprites took real time since the loader's tick; re-sync GSAP's clock so the film starts at `from`.
      gsap.ticker.tick();
      probedAt = view.performance.now();
      tl.play(from);

      return () => {
        if (disposed) return;
        disposed = true;
        view.removeEventListener("resize", onResize);
        tl.kill();
        root.remove();
        release();
      };
    },
  };
}

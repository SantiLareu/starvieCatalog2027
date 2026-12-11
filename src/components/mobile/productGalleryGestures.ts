/** Movement under this distance (CSS px) is still a tap. */
export const TAP_SLOP = 10;
/** Horizontal travel that changes photo. */
export const SWIPE_MIN = 48;
export const DOUBLE_TAP_MS = 300;
export const DOUBLE_TAP_SLOP = 30;
/** Drag that follows the finger past the first or last photo. */
const EDGE_RESISTANCE = 0.3;

/** One single-finger press, from pointerdown until its pointer ends. */
export type Press = {
  pointerId: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  /** Decided once the press leaves TAP_SLOP, then fixed. */
  axis: "pending" | "x" | "y";
  /** A second finger joined: neither tap nor swipe (pinch owns it). */
  multi: boolean;
};
export type PressOutcome = "tap" | "next" | "previous" | "none";
export type TapPoint = { time: number; x: number; y: number };

export function beginPress(pointerId: number, x: number, y: number): Press {
  return { pointerId, startX: x, startY: y, dx: 0, dy: 0, axis: "pending", multi: false };
}

/** Mutates the press (pointermove runs every frame). Moves of other pointers are ignored. */
export function movePress(press: Press, pointerId: number, x: number, y: number): Press {
  if (pointerId !== press.pointerId) return press;
  press.dx = x - press.startX;
  press.dy = y - press.startY;
  if (press.axis === "pending" && Math.hypot(press.dx, press.dy) > TAP_SLOP) {
    press.axis = Math.abs(press.dx) > Math.abs(press.dy) ? "x" : "y";
  }
  return press;
}

export function markMultiTouch(press: Press) {
  press.multi = true;
}

/** `cancelled`: pointercancel (the browser took the gesture). `canSwipe`: false while zoomed (drag pans). */
export function endPress(press: Press | null, { cancelled, canSwipe }: { cancelled: boolean; canSwipe: boolean }): PressOutcome {
  if (!press || press.multi || cancelled) return "none";
  if (press.axis === "pending") return "tap";
  if (press.axis === "x" && canSwipe && Math.abs(press.dx) >= SWIPE_MIN) return press.dx < 0 ? "next" : "previous";
  return "none";
}

export function isDoubleTap(previous: TapPoint | null, next: TapPoint) {
  return previous !== null
    && next.time - previous.time < DOUBLE_TAP_MS
    && Math.hypot(next.x - previous.x, next.y - previous.y) < DOUBLE_TAP_SLOP;
}

/** Drag offset that follows the finger, resisting where there is no photo to reveal. */
export function swipeOffset(dx: number, position: number, count: number) {
  const atEdge = (position <= 0 && dx > 0) || (position >= count - 1 && dx < 0);
  return atEdge ? dx * EDGE_RESISTANCE : dx;
}

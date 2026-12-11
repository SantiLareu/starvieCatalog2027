import { describe, expect, it } from "vitest";
import {
  DOUBLE_TAP_MS,
  SWIPE_MIN,
  TAP_SLOP,
  beginPress,
  endPress,
  isDoubleTap,
  markMultiTouch,
  movePress,
  swipeOffset,
} from "./productGalleryGestures";

function press(dx: number, dy: number, steps = 4) {
  const state = beginPress(7, 100, 200);
  for (let step = 1; step <= steps; step += 1) movePress(state, 7, 100 + dx * step / steps, 200 + dy * step / steps);
  return state;
}

describe("productGalleryGestures: toque, deslizamiento, cancelación y pellizco", () => {
  it("un toque dentro del margen de 10 px es tap, también con un leve temblor", () => {
    expect(TAP_SLOP).toBe(10);
    expect(endPress(press(0, 0), { cancelled: false, canSwipe: true })).toBe("tap");
    expect(endPress(press(6, -7), { cancelled: false, canSwipe: true })).toBe("tap");
    expect(endPress(press(6, -7), { cancelled: false, canSwipe: false })).toBe("tap");
  });

  it("deslizar horizontal desde 48 px cambia de foto en la dirección del gesto y anula el toque", () => {
    expect(SWIPE_MIN).toBe(48);
    expect(endPress(press(-48, 4), { cancelled: false, canSwipe: true })).toBe("next");
    expect(endPress(press(60, -10), { cancelled: false, canSwipe: true })).toBe("previous");
    expect(endPress(press(-47, 0), { cancelled: false, canSwipe: true })).toBe("none");
  });

  it("un arrastre vertical nunca cambia de foto ni abre (queda para el scroll de la ficha)", () => {
    const vertical = press(-30, 120);
    expect(vertical.axis).toBe("y");
    expect(endPress(vertical, { cancelled: false, canSwipe: true })).toBe("none");
  });

  it("el eje se decide al superar el margen y no cambia después", () => {
    const state = beginPress(1, 0, 0);
    movePress(state, 1, 12, 3);
    expect(state.axis).toBe("x");
    movePress(state, 1, 14, 200);
    expect(state.axis).toBe("x");
    expect(endPress(state, { cancelled: false, canSwipe: true })).toBe("none");
  });

  it("con zoom (canSwipe=false) un arrastre horizontal es pan, no cambio de foto", () => {
    expect(endPress(press(-120, 0), { cancelled: false, canSwipe: false })).toBe("none");
  });

  it("pointercancel (el navegador tomó el scroll) no es tap ni swipe", () => {
    expect(endPress(press(0, 0), { cancelled: true, canSwipe: true })).toBe("none");
    expect(endPress(press(-90, 0), { cancelled: true, canSwipe: true })).toBe("none");
  });

  it("un segundo dedo (pellizco) anula el toque y el deslizamiento", () => {
    const tap = beginPress(1, 50, 50);
    markMultiTouch(tap);
    expect(endPress(tap, { cancelled: false, canSwipe: true })).toBe("none");
    const swipe = press(-90, 0);
    markMultiTouch(swipe);
    expect(endPress(swipe, { cancelled: false, canSwipe: true })).toBe("none");
    expect(endPress(null, { cancelled: false, canSwipe: true })).toBe("none");
  });

  it("los movimientos de otro puntero no alteran la pulsación", () => {
    const state = beginPress(1, 0, 0);
    movePress(state, 2, 200, 0);
    expect(state.dx).toBe(0);
    expect(endPress(state, { cancelled: false, canSwipe: true })).toBe("tap");
  });

  it("doble toque: dos toques en menos de 300 ms y a menos de 30 px", () => {
    expect(DOUBLE_TAP_MS).toBe(300);
    const first = { time: 1000, x: 10, y: 10 };
    expect(isDoubleTap(null, first)).toBe(false);
    expect(isDoubleTap(first, { time: 1299, x: 30, y: 25 })).toBe(true);
    expect(isDoubleTap(first, { time: 1300, x: 10, y: 10 })).toBe(false);
    expect(isDoubleTap(first, { time: 1100, x: 50, y: 10 })).toBe(false);
  });

  it("el arrastre sigue al dedo y resiste en los extremos de la galería", () => {
    expect(swipeOffset(-80, 1, 3)).toBe(-80);
    expect(swipeOffset(80, 1, 3)).toBe(80);
    expect(swipeOffset(80, 0, 3)).toBeCloseTo(24);
    expect(swipeOffset(-80, 2, 3)).toBeCloseTo(-24);
    expect(swipeOffset(-80, 0, 1)).toBeCloseTo(-24);
  });
});

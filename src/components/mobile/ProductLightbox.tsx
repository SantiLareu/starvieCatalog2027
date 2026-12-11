import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  type RefObject,
  type SyntheticEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { createPortal } from "react-dom";
import { ProductImage } from "../ProductImage";
import {
  beginPress,
  endPress,
  isDoubleTap,
  markMultiTouch,
  movePress,
  swipeOffset,
  type Press,
  type TapPoint,
} from "./productGalleryGestures";
import "./product-lightbox.css";

type Gsap = typeof import("gsap").gsap;
type Timeline = ReturnType<Gsap["timeline"]>;
type Phase = "opening" | "open" | "closing";
type Box = { left: number; top: number; width: number; height: number };
type PointerHandler = (event: ReactPointerEvent<HTMLDivElement>) => void;

export type ProductLightboxHandle = { close: () => void };
export type ProductLightboxImage = { src: string; source: string; index: number };

type ProductLightboxProps = {
  ref?: Ref<ProductLightboxHandle>;
  title: string;
  images: ProductLightboxImage[];
  position: number;
  view: { zoom: number; x: number; y: number };
  zoomLabel: string;
  maxZoom: number;
  doubleTapZoom: number;
  dragging: boolean;
  /** The sheet's zoom engine measures and clamps against the current photo's fitted frame. */
  frameRef: RefObject<HTMLDivElement | null>;
  zoom: {
    onPointerDown: PointerHandler;
    onPointerMove: PointerHandler;
    onPointerEnd: PointerHandler;
    onWheel: (event: ReactWheelEvent<HTMLDivElement>) => void;
    zoomIn: () => void;
    zoomOut: () => void;
    reset: () => void;
    zoomAt: (zoom: number, clientX?: number, clientY?: number) => void;
  };
  onPrevious: () => void;
  onNext: () => void;
  onImageError: (index: number) => void;
  /** The sheet's photo: where the flight starts and lands, and where focus returns. */
  sourceRef: RefObject<HTMLElement | null>;
  sheetRef: RefObject<HTMLElement | null>;
  onClosed: () => void;
};

const EASE = "power3.out";
/** Longest the opening waits for GSAP before the viewer snaps open instead. */
const OPEN_WAIT_MS = 500;
let gsapPromise: Promise<Gsap | null> | null = null;
let readyGsap: Gsap | null = null;

/** GSAP loads only for phones; a failed or stalled load means the viewer snaps open and closed. */
export function loadGalleryMotion(): Promise<Gsap | null> {
  gsapPromise ??= import("gsap").then(
    module => {
      module.gsap.ticker.tick();
      return (readyGsap = module.gsap);
    },
    () => {
      gsapPromise = null;
      return null;
    },
  );
  return gsapPromise;
}

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
const pad = (value: number) => String(value).padStart(2, "0");
const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();

function boxOf(element: Element): Box {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

function sourceImage(source: HTMLElement | null) {
  return source?.querySelector<HTMLImageElement>("img.product-gallery-image:not(.is-retained)") ?? null;
}

/** Transform that draws the fly (laid out at `to`) over `from`. */
function placedAt(from: Box, to: Box) {
  return { x: from.left - to.left, y: from.top - to.top, scaleX: from.width / to.width, scaleY: from.height / to.height };
}

export function ProductLightbox({
  ref,
  title,
  images,
  position,
  view,
  zoomLabel,
  maxZoom,
  doubleTapZoom,
  dragging,
  frameRef,
  zoom,
  onPrevious,
  onNext,
  onImageError,
  sourceRef,
  sheetRef,
  onClosed,
}: ProductLightboxProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const flyRef = useRef<HTMLImageElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [phase, setPhaseState] = useState<Phase>(() => (prefersReducedMotion() ? "open" : "opening"));
  const phaseRef = useRef(phase);
  const runRef = useRef(0);
  const timelineRef = useRef<Timeline | null>(null);
  const pressRef = useRef<Press | null>(null);
  const pressAtBaseRef = useRef(true);
  const lastTapRef = useRef<TapPoint | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  const count = images.length;
  // Published originals already loaded and decoded in this viewer: shown at every zoom, never downgraded.
  const [sharp, setSharp] = useState<ReadonlySet<string>>(() => new Set());
  const sharpRef = useRef(sharp);
  sharpRef.current = sharp;
  const selectedOriginal = images[position]?.src;

  // Opening the viewer is the expansion: fetch and decode only the selected photo's original, off
  // screen, while its optimized version stays visible; a deselected or failed original is dropped.
  useEffect(() => {
    if (!selectedOriginal || sharpRef.current.has(selectedOriginal)) return;
    let current = true;
    const original = new Image();
    original.decoding = "async";
    const promote = () => {
      if (current) setSharp(previous => new Set(previous).add(selectedOriginal));
    };
    original.src = selectedOriginal;
    original.decode().then(promote, () => {
      // Some browsers refuse to pre-decode very large images that still load and paint.
      if (original.complete && original.naturalWidth > 0) promote();
    });
    return () => {
      current = false;
      if (!original.complete) original.removeAttribute("src");
    };
  }, [selectedOriginal]);

  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const setLifted = useCallback((lifted: boolean) => {
    if (lifted) sourceRef.current?.setAttribute("data-lifted", "");
    else sourceRef.current?.removeAttribute("data-lifted");
  }, [sourceRef]);

  const startFlight = useCallback((to: Box, src: string) => {
    const fly = flyRef.current!;
    fly.src = src;
    Object.assign(fly.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px` });
    fly.setAttribute("data-flying", "");
  }, []);

  const endFlight = useCallback((gsap?: Gsap) => {
    const fly = flyRef.current;
    if (!fly) return;
    fly.removeAttribute("data-flying");
    gsap?.set(fly, { clearProps: "transform,boxShadow" });
  }, []);

  const controls = () => rootRef.current?.querySelectorAll<HTMLElement>("[data-lightbox-control]") ?? [];

  useLayoutEffect(() => {
    const run = ++runRef.current;
    closeButtonRef.current?.focus({ preventScroll: true });
    sheetRef.current?.setAttribute("inert", "");
    let timer: number | undefined;
    if (phaseRef.current === "opening") {
      const stalled = new Promise<null>(resolve => { timer = window.setTimeout(resolve, OPEN_WAIT_MS, null); });
      // Settles once: GSAP arriving after the wait never starts a transition.
      void Promise.race([loadGalleryMotion(), stalled]).then(gsap => {
        window.clearTimeout(timer);
        if (run !== runRef.current) return;
        const source = sourceRef.current;
        const frame = frameRef.current;
        const from = source ? boxOf(source) : null;
        const to = frame ? boxOf(frame) : null;
        if (!gsap || !from || !to || !from.width || !to.width) {
          setPhase("open");
          return;
        }
        const image = sourceImage(source);
        const fly = flyRef.current!;
        const items = controls();
        startFlight(to, image?.currentSrc || image?.src || "");
        setLifted(true);
        // Lift off the frame (160 ms), travel to the fitted photo (220 ms) while the room darkens, then the controls.
        timelineRef.current = gsap.timeline({
          onComplete: () => {
            if (run !== runRef.current) return;
            timelineRef.current = null;
            gsap.set([...items, backdropRef.current], { clearProps: "opacity,transform" });
          },
        })
          .set(items, { opacity: 0, y: 8 }, 0)
          .fromTo(fly, { ...placedAt(from, to), transformOrigin: "0 0", boxShadow: "0 0 0 rgba(0,0,0,0.48)" }, {
            ...placedAt({ left: from.left - from.width * 0.02, top: from.top - from.height * 0.02 - 6, width: from.width * 1.04, height: from.height * 1.04 }, to),
            boxShadow: "0 34px 100px rgba(0,0,0,0.72)",
            duration: 0.16,
            ease: "power2.out",
          }, 0)
          .to(fly, { x: 0, y: 0, scaleX: 1, scaleY: 1, boxShadow: "0 0 0 rgba(0,0,0,0.48)", duration: 0.22, ease: EASE }, 0.16)
          .fromTo(backdropRef.current, { opacity: 0 }, { opacity: 1, duration: 0.18, ease: "power1.out" }, 0.12)
          .call(() => {
            endFlight(gsap);
            setPhase("open");
          }, undefined, 0.38)
          .to(items, { opacity: 1, y: 0, duration: 0.22, ease: EASE }, 0.38);
      });
    }
    return () => {
      window.clearTimeout(timer);
      runRef.current += 1;
      timelineRef.current?.kill();
      timelineRef.current = null;
      sheetRef.current?.removeAttribute("inert");
      sourceRef.current?.removeAttribute("data-lifted");
    };
  }, [endFlight, frameRef, setLifted, setPhase, sheetRef, sourceRef, startFlight]);

  const close = useCallback(() => {
    if (phaseRef.current === "closing") return;
    const run = ++runRef.current;
    timelineRef.current?.kill();
    timelineRef.current = null;
    const fly = flyRef.current;
    const flying = fly?.hasAttribute("data-flying") ? fly : null;
    const current = flying ?? stageRef.current?.querySelector<HTMLImageElement>(".product-lightbox__slide.is-current img") ?? null;
    const from = current ? boxOf(current) : null;
    const src = current ? current.currentSrc || current.src : "";
    sheetRef.current?.removeAttribute("inert");
    sourceRef.current?.focus({ preventScroll: true });
    const finish = () => {
      if (run !== runRef.current) return;
      setLifted(false);
      onClosedRef.current();
    };
    // Closing never waits for GSAP: without a loaded copy the viewer snaps shut.
    const gsap = readyGsap;
    const source = sourceRef.current;
    const to = gsap && source && !prefersReducedMotion() ? boxOf(source) : null;
    if (!gsap || !from || !from.width || !to || !to.width) {
      finish();
      return;
    }
    setPhase("closing");
    if (!flying) startFlight(to, src);
    else Object.assign(flying.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px` });
    setLifted(true);
    timelineRef.current = gsap.timeline({ onComplete: finish })
      .to(controls(), { opacity: 0, duration: 0.12, ease: "power1.out" }, 0)
      .to(backdropRef.current, { opacity: 0, duration: 0.18, ease: "power1.out" }, 0.04)
      .fromTo(flyRef.current, { ...placedAt(from, to), transformOrigin: "0 0", boxShadow: "0 0 0 rgba(0,0,0,0.48)" }, {
        x: 0, y: 0, scaleX: 1, scaleY: 1, duration: 0.22, ease: EASE,
      }, 0);
  }, [setLifted, setPhase, sheetRef, sourceRef, startFlight]);

  useImperativeHandle(ref, () => ({ close }), [close]);

  const setDrag = (offset: number | null) => {
    const track = trackRef.current;
    const stage = stageRef.current;
    if (!track || !stage) return;
    if (offset === null) {
      track.style.removeProperty("--product-lightbox-drag");
      stage.removeAttribute("data-swiping");
    } else {
      track.style.setProperty("--product-lightbox-drag", `${offset}px`);
      stage.setAttribute("data-swiping", "");
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (phaseRef.current !== "open") return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    zoom.onPointerDown(event);
    const press = pressRef.current;
    if (press) {
      if (press.pointerId !== event.pointerId) {
        markMultiTouch(press);
        setDrag(null);
      }
      return;
    }
    pressRef.current = beginPress(event.pointerId, event.clientX, event.clientY);
    pressAtBaseRef.current = viewRef.current.zoom <= 1;
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    zoom.onPointerMove(event);
    const press = pressRef.current;
    if (!press || press.multi || press.pointerId !== event.pointerId) return;
    movePress(press, event.pointerId, event.clientX, event.clientY);
    if (press.axis === "x" && pressAtBaseRef.current && viewRef.current.zoom <= 1) {
      setDrag(swipeOffset(press.dx, position, count));
    }
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    zoom.onPointerEnd(event);
    const press = pressRef.current;
    if (!press || press.pointerId !== event.pointerId) return;
    pressRef.current = null;
    setDrag(null);
    const outcome = endPress(press, {
      cancelled: event.type === "pointercancel",
      canSwipe: pressAtBaseRef.current && viewRef.current.zoom <= 1,
    });
    if (outcome === "next" && position < count - 1) onNext();
    else if (outcome === "previous" && position > 0) onPrevious();
    else if (outcome === "tap") {
      const tap = { time: performance.now(), x: event.clientX, y: event.clientY };
      if (!isDoubleTap(lastTapRef.current, tap)) {
        lastTapRef.current = tap;
        return;
      }
      lastTapRef.current = null;
      if (viewRef.current.zoom > 1) zoom.reset();
      else zoom.zoomAt(doubleTapZoom, event.clientX, event.clientY);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const root = rootRef.current;
    if (!root) return;
    const focusables = [...root.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !root.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !root.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div
      ref={rootRef}
      className="product-lightbox"
      data-phase={phase}
      role="dialog"
      aria-modal="true"
      aria-label={`Visor de imágenes: ${title}`}
      onKeyDown={handleKeyDown}
      onPointerDown={stopPropagation}
      onPointerMove={stopPropagation}
      onPointerUp={stopPropagation}
      onPointerCancel={stopPropagation}
      onMouseDown={stopPropagation}
      onMouseMove={stopPropagation}
      onMouseUp={stopPropagation}
      onTouchStart={stopPropagation}
      onTouchMove={stopPropagation}
      onTouchEnd={stopPropagation}
      onClick={stopPropagation}
      onWheel={stopPropagation}
    >
      <div ref={backdropRef} className="product-lightbox__backdrop" />
      <div
        ref={stageRef}
        className="product-lightbox__stage"
        data-zoom={view.zoom.toFixed(2)}
        data-gesturing={dragging ? "" : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onWheel={zoom.onWheel}
      >
        <div
          ref={trackRef}
          className="product-lightbox__track"
          style={{ "--product-lightbox-position": position } as CSSProperties}
        >
          {images.map((image, index) => {
            const isCurrent = index === position;
            return (
              <div
                key={image.src}
                className={`product-lightbox__slide${isCurrent ? " is-current" : ""}`}
                aria-hidden={isCurrent ? undefined : true}
              >
                <div ref={isCurrent ? frameRef : undefined} className="product-lightbox__frame">
                  {Math.abs(index - position) <= 1 ? (
                    <ProductImage
                      key={image.source}
                      source={image.source}
                      original={image.src}
                      zoomed={sharp.has(image.src)}
                      alt={`${title}, imagen ${index + 1} de ${count}`}
                      draggable={false}
                      decoding="async"
                      style={isCurrent ? { transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.zoom})` } : undefined}
                      onError={() => onImageError(image.index)}
                    />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <img ref={flyRef} className="product-lightbox__fly" alt="" aria-hidden="true" draggable={false} />
      <p className="product-lightbox__count" data-lightbox-control="" aria-live="polite">
        {pad(position + 1)} / {pad(count)}
      </p>
      {count > 1 ? (
        <div className="product-lightbox__nav" data-lightbox-control="">
          <button className="product-lightbox__arrow product-lightbox__arrow--previous" type="button" onClick={onPrevious} disabled={position === 0} aria-label="Imagen anterior">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button className="product-lightbox__arrow product-lightbox__arrow--next" type="button" onClick={onNext} disabled={position === count - 1} aria-label="Imagen siguiente">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      ) : null}
      <div className="product-lightbox__bar" data-lightbox-control="">
        <div className="product-lightbox__zoom" role="group" aria-label="Controles de zoom">
          <button type="button" onClick={zoom.zoomOut} disabled={view.zoom <= 1} aria-label="Alejar imagen">−</button>
          <button className="product-lightbox__level" type="button" onClick={zoom.reset} disabled={view.zoom <= 1} aria-label="Restablecer zoom">
            {zoomLabel}
          </button>
          <button type="button" onClick={zoom.zoomIn} disabled={view.zoom >= maxZoom} aria-label="Acercar imagen">+</button>
        </div>
        <button ref={closeButtonRef} className="product-lightbox__close" type="button" onClick={close} aria-label="Cerrar visor">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span>Cerrar</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}

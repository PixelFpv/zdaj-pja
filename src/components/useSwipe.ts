import { useEffect, useLayoutEffect, useRef, type PointerEvent } from 'react';

/** Distance in px after which releasing the card counts as an answer. */
export const SWIPE = 90;
/** A quick flick (px/ms) counts too, once the card has moved this far. */
const FLICK_SPEED = 0.45;
const FLICK_MIN = 28;
const EXIT_MS = 260;

export const buzz = (pattern: number | number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* haptics are optional */
  }
};

interface Drag {
  id: number;
  x: number;
  lastX: number;
  lastT: number;
  speed: number;
  armed: boolean;
  moved: boolean;
}

/**
 * Tinder-style swiping for a `.deck` holding a `.swipe` card. The card follows the
 * finger through CSS variables, so dragging never re-renders it. `onSwipe` gets the
 * direction (1 right, -1 left) and the distance moved when a swipe is released.
 */
export function useSwipe(key: unknown, onSwipe: (direction: 1 | -1, moved: number) => void) {
  const deck = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const leaving = useRef(0);
  const dragged = useRef(false);

  const place = (dx: number) => {
    deck.current?.style.setProperty('--dx', String(Math.round(dx)));
    deck.current?.style.setProperty('--p', String(Math.min(1, Math.abs(dx) / SWIPE)));
  };

  useLayoutEffect(() => {
    deck.current?.classList.remove('dragging', 'exiting');
    deck.current?.removeAttribute('data-armed');
    deck.current?.style.setProperty('--from', '0');
    place(0);
    clearTimeout(leaving.current);
    leaving.current = 0;
  }, [key]);
  useEffect(() => () => clearTimeout(leaving.current), []);

  /** Throws the card off screen, then calls `then` once it is gone. False if one is already flying. */
  const flyOut = (direction: number, then: () => void) => {
    if (leaving.current) return false;
    deck.current?.classList.add('exiting');
    place(direction * (window.innerWidth + 160));
    leaving.current = window.setTimeout(then, EXIT_MS);
    return true;
  };

  /** Springs the card back to the centre with a wobble, from where it was let go. */
  const bounce = (moved: number) => {
    deck.current?.style.setProperty('--from', String(Math.round(moved)));
    place(0);
  };

  const endDrag = () => {
    drag.current = null;
    deck.current?.classList.remove('dragging');
    deck.current?.removeAttribute('data-armed');
  };

  const handlers = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.pointerType !== 'touch' || drag.current || leaving.current) return;
      // Leave wide code blocks and tables free to scroll sideways.
      for (let el = e.target as HTMLElement | null; el && el !== e.currentTarget; el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return;
      }
      dragged.current = false;
      drag.current = { id: e.pointerId, x: e.clientX, lastX: e.clientX, lastT: e.timeStamp, speed: 0, armed: false, moved: false };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (d?.id !== e.pointerId) return;
      const dx = e.clientX - d.x;
      if (!d.moved) {
        if (Math.abs(dx) < 6) return;
        d.moved = true;
        dragged.current = true;
        deck.current?.classList.add('dragging');
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      const dt = e.timeStamp - d.lastT;
      if (dt > 0) d.speed = 0.6 * d.speed + 0.4 * ((e.clientX - d.lastX) / dt);
      d.lastX = e.clientX;
      d.lastT = e.timeStamp;
      const armed = Math.abs(dx) >= SWIPE;
      if (armed !== d.armed) {
        d.armed = armed;
        if (armed) buzz(8);
      }
      if (armed) deck.current?.setAttribute('data-armed', '');
      else deck.current?.removeAttribute('data-armed');
      place(dx);
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (d?.id !== e.pointerId) return;
      const moved = e.clientX - d.x;
      const flick = Math.abs(d.speed) > FLICK_SPEED && Math.abs(moved) > FLICK_MIN && Math.sign(d.speed) === Math.sign(moved) && e.timeStamp - d.lastT < 80;
      endDrag();
      if (d.moved && (Math.abs(moved) >= SWIPE || flick)) onSwipe(moved > 0 ? 1 : -1, moved);
      else place(0);
    },
    onPointerCancel() {
      endDrag();
      place(0);
    },
  };

  /** True once, right after a drag, so the click that ends it can be ignored. */
  const consumeDrag = () => {
    const was = dragged.current;
    dragged.current = false;
    return was;
  };

  return { deck, handlers, flyOut, bounce, consumeDrag };
}

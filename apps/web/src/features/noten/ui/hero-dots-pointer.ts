import { type DotLook, drawnRadius } from './hero-dots-canvas.ts';
import { type DotWay, seenAt } from './hero-dots-model.ts';
import type { HeroDot } from './hero-layout.ts';

/**
 * Lets the pointer find the dots of the hero while they move. The figure's
 * circles, which the pointer finds, are put at the dots' places only once
 * the dots rest (hero-dots-motion.ts); until then they lie astray, and the
 * pointer goes through them. Instead the dot drawn under the pointer is
 * looked for among the dots as they were last drawn, on every frame and
 * whenever the pointer touches down or moves. Only its circle is put where
 * the dot is drawn, and the page is told that the pointer went over it, as it
 * is at rest: that picks out its Fach, and the tooltip names its Note.
 */

export type PointedDots = {
  readonly group: SVGGElement | null;
  /** How many of the dots are shown: the first `count`. */
  readonly count: number;
  readonly ways: ReadonlyArray<DotWay>;
  readonly looks: ReadonlyArray<DotLook | undefined>;
  /** When the canvas was last drawn. */
  readonly drawnAt: number;
  /** Where each of the figure's circles is put; a circle moved here is marked as not put. */
  readonly put: Array<HeroDot | undefined>;
};

export type Pointing = {
  /** Whether the circles may lie elsewhere than their dots are drawn. */
  readonly setAstray: (astray: boolean) => void;
  /** Looks again for the dot under the pointer, as the dots were last drawn. */
  readonly follow: () => void;
  /** Listens to the pointer over the figure the dots are in now. */
  readonly watch: () => void;
  /** Forgets the circles, as when they were drawn anew. */
  readonly reset: () => void;
  readonly stop: () => void;
};

type Found = { readonly index: number; readonly seen: HeroDot };

/** The topmost dot that is shown and drawn under `point`, in the dots' own coordinates. */
const dotUnder = (dots: PointedDots, point: DOMPoint): Found | null => {
  for (let index = dots.count - 1; index >= 0; index -= 1) {
    const way = dots.ways[index];
    const look = dots.looks[index];
    if (way !== undefined && look !== undefined) {
      const seen = seenAt(way, dots.drawnAt);
      const reach = drawnRadius(seen.r, look.ring) + look.lineWidth / 2;
      if (
        seen.alpha > 0 &&
        (point.x - seen.x) ** 2 + (point.y - seen.y) ** 2 <= reach ** 2
      ) {
        return { index, seen };
      }
    }
  }
  return null;
};

/** Puts a circle where its dot is drawn; once the dots rest, it is put at its place again. */
const putFound = (dots: PointedDots, { index, seen }: Found): void => {
  const circle = dots.group?.children[index];
  if (circle !== undefined) {
    circle.setAttribute('cx', `${seen.x}`);
    circle.setAttribute('cy', `${seen.y}`);
    circle.setAttribute(
      'r',
      `${drawnRadius(seen.r, circle.hasAttribute('data-ring'))}`,
    );
    dots.put[index] = undefined;
  }
};

/** While the circles lie astray the pointer goes through them, so it finds none where no dot is drawn. */
const letThrough = (group: SVGGElement | null, through: boolean): void => {
  if (through) {
    group?.style.setProperty('pointer-events', 'none');
  } else {
    group?.style.removeProperty('pointer-events');
  }
};

export const createPointing = (dots: PointedDots): Pointing => {
  let astray = false;
  let pointer: { readonly x: number; readonly y: number } | null = null;
  /** The circle the page was last told the pointer is over, if it is one of the dots. */
  let pointed: number | null = null;
  /** A circle the page was told of here but the browser never found, so it is told here when the pointer leaves it. */
  let told: number | null = null;

  /** Tells the page the pointer left the circle that only this module told it of. */
  const leaveTold = (relatedTarget: EventTarget | null): void => {
    const circle = told === null ? undefined : dots.group?.children[told];
    told = null;
    circle?.dispatchEvent(
      new PointerEvent('pointerout', { bubbles: true, relatedTarget }),
    );
  };
  let watching: {
    readonly figure: SVGSVGElement;
    readonly stop: AbortController;
  } | null = null;

  /** Tells the page the pointer went from one of the circles to another, or to the figure around them. */
  const tell = (index: number | null): void => {
    const figure = dots.group?.ownerSVGElement;
    if (dots.group === null || figure === null || figure === undefined) {
      return;
    }
    const from = pointed === null ? figure : dots.group.children[pointed];
    const to = index === null ? figure : dots.group.children[index];
    pointed = index;
    told = index;
    from?.dispatchEvent(
      new PointerEvent('pointerout', { bubbles: true, relatedTarget: to }),
    );
    to?.dispatchEvent(
      new PointerEvent('pointerover', { bubbles: true, relatedTarget: from }),
    );
  };

  const follow = (): void => {
    if (!astray || pointer === null) {
      return;
    }
    const matrix = dots.group?.getScreenCTM();
    if (matrix === null || matrix === undefined) {
      return;
    }
    const found = dotUnder(
      dots,
      new DOMPoint(pointer.x, pointer.y).matrixTransform(matrix.inverse()),
    );
    if (found !== null) {
      putFound(dots, found);
    }
    const index = found?.index ?? null;
    if (index !== pointed) {
      tell(index);
    }
  };

  // A finger that touches down and stays still sends no move, so the place it touched is taken from its touching down too.
  const onPointerAt = (event: PointerEvent): void => {
    pointer = { x: event.clientX, y: event.clientY };
    follow();
  };
  // A lifted finger is nowhere, unlike a mouse whose button was let go.
  const onPointerUp = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') {
      pointer = null;
    }
  };
  // Whatever the page was told the pointer went over, by the browser or by `tell`.
  const onPointerOver = (event: PointerEvent): void => {
    const index =
      event.target instanceof Element && dots.group !== null
        ? Array.prototype.indexOf.call(dots.group.children, event.target)
        : -1;
    // The browser found something else: it does not know to tell the page the pointer left the told circle.
    if (event.isTrusted && told !== null) {
      if (index === told) {
        told = null;
      } else {
        leaveTold(event.target);
      }
    }
    pointed = index < 0 ? null : index;
  };
  const onPointerLeave = (event: PointerEvent): void => {
    pointer = null;
    pointed = null;
    if (told !== null) {
      leaveTold(event.relatedTarget);
    }
  };

  const stop = (): void => {
    watching?.stop.abort();
    watching = null;
  };

  return {
    setAstray: (next) => {
      if (next !== astray) {
        astray = next;
        letThrough(dots.group, astray);
      }
    },
    follow,
    watch: () => {
      const figure = dots.group?.ownerSVGElement ?? null;
      if (figure === watching?.figure) {
        return;
      }
      stop();
      if (figure !== null) {
        const controller = new AbortController();
        const options = { passive: true, signal: controller.signal };
        figure.addEventListener('pointerdown', onPointerAt, options);
        figure.addEventListener('pointermove', onPointerAt, options);
        figure.addEventListener('pointerup', onPointerUp, options);
        figure.addEventListener('pointercancel', onPointerUp, options);
        figure.addEventListener('pointerover', onPointerOver, options);
        figure.addEventListener('pointerleave', onPointerLeave, options);
        watching = { figure, stop: controller };
      }
    },
    reset: () => {
      astray = false;
      pointed = null;
      told = null;
    },
    stop,
  };
};

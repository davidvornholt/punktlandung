import {
  type DotLook,
  drawDots,
  drawnRadius,
  fitCanvas,
  type Lean,
  readLooks,
} from './hero-dots-canvas.ts';
import {
  type Arrival,
  alphaOf,
  type DotWay,
  fadedTo,
  nextWay,
  restingWay,
  seenAt,
  wayEnds,
} from './hero-dots-model.ts';
import { createPointing, type Pointing } from './hero-dots-pointer.ts';
import type { HeroDot, HeroLayout } from './hero-layout.ts';
import type { HeroDotInfo } from './hero-model.ts';

/**
 * Keeps the dots of the hero drawn where they are seen. While a dot moves,
 * the canvas over the figure is drawn anew on every frame, every dot with
 * its size and place of that frame, so all of them move together however
 * many Noten there are: drawing a dot on the canvas costs a fraction of
 * what moving one of the figure's circles costs the browser.
 *
 * The figure's circles, which nobody sees, are put at the dots' places once
 * the dots have come to rest, so that pointing at one finds the Note drawn
 * there. Putting a circle at a new place makes the browser work out its
 * style again, so a frame puts at most `perFrame` circles. Until then the
 * dot under the pointer is found without them (hero-dots-pointer.ts).
 */

const sync = {
  perFrame: 120,
  /** A little longer than the colour tokens ease after the system scheme changed (recolouring.ts). */
  recolouringMs: 800,
} as const;

type Parts = {
  readonly dots: SVGGElement | null;
  readonly canvas: HTMLCanvasElement | null;
};

type Change = {
  /** The dots React draws: when they change, they are put at their places at once. */
  readonly drawing: ReadonlyArray<HeroDotInfo>;
  readonly was: number;
  readonly count: number;
  readonly arrival: Arrival;
  readonly animate: boolean;
};

export type DotsMotion = {
  /**
   * Draws the dots at their places in `layout`. With `animate`, each goes
   * there from where it is seen and the dots from `was` to `count` land;
   * otherwise all are put there at once.
   */
  readonly show: (parts: Parts, layout: HeroLayout, change: Change) => void;
  /** Picks out the Noten of one Fach, or none: the others step back. */
  readonly pick: (fachId: string | null, animate: boolean) => void;
  /** Leans the dots with the bar. */
  readonly lean: (lean: Lean | null) => void;
  /** Stops drawing; what is drawn stays. */
  readonly stop: () => void;
};

type State = {
  group: SVGGElement | null;
  canvas: HTMLCanvasElement | null;
  drawing: ReadonlyArray<HeroDotInfo>;
  size: { readonly width: number; readonly height: number };
  ways: ReadonlyArray<DotWay>;
  looks: ReadonlyArray<DotLook | undefined>;
  /** Where each of the figure's circles is put. */
  put: Array<HeroDot | undefined>;
  count: number;
  picked: string | null;
  leaning: Lean | null;
  /** Until when a dot is still on its way. */
  until: number;
  /** Until when the colours ease after the system scheme changed; 0 once they are read as they end. */
  recolouringUntil: number;
  /** Whether the dots are drawn as they rest, once their ways have ended. */
  restDrawn: boolean;
  /** When the canvas was last drawn, so a frame the bar already leaned in is not drawn twice. */
  drawnAt: number;
};

const sameDot = (left: HeroDot | undefined, right: HeroDot): boolean =>
  left !== undefined &&
  left.x === right.x &&
  left.y === right.y &&
  left.r === right.r;

/** The time of the frame being drawn, or of the last one outside a frame. */
const frameTime = (): number => {
  const time = document.timeline.currentTime;
  return typeof time === 'number' ? time : performance.now();
};

const draw = (state: State, now: number): void => {
  state.drawnAt = now;
  if (state.canvas !== null) {
    fitCanvas(state.canvas, state.size);
    drawDots(
      state.canvas,
      state.ways.map((way) => seenAt(way, now)),
      state.looks,
      state.leaning,
    );
  }
};

const readColours = (state: State): void => {
  state.looks =
    state.group === null
      ? []
      : readLooks(
          state.group.children,
          state.drawing.map((dot) => `${dot.stratum}:${dot.ring}`),
        );
};

/** How much of the dot at `index` is seen once it has arrived, with the Fach that is picked out. */
const alphaAt = (state: State, index: number): number =>
  alphaOf({
    shown: index < state.count,
    fachId: state.drawing[index]?.fachId ?? '',
    pick: state.picked,
  });

/** Puts up to `limit` of the figure's circles at their dots' places; tells whether any still waits. */
const putCircles = (state: State, limit: number): boolean => {
  let left = limit;
  for (const [index, way] of state.ways.entries()) {
    const circle = state.group?.children[index];
    if (circle !== undefined && !sameDot(state.put[index], way.place)) {
      if (left === 0) {
        return true;
      }
      const { x, y, r } = way.place;
      circle.setAttribute('cx', `${x}`);
      circle.setAttribute('cy', `${y}`);
      circle.setAttribute(
        'r',
        `${drawnRadius(r, circle.hasAttribute('data-ring'))}`,
      );
      state.put[index] = way.place;
      left -= 1;
    }
  }
  return false;
};

/** Draws the frame at `now`; tells whether the next frame must be drawn too. */
const drawFrame = (state: State, pointing: Pointing, now: number): boolean => {
  const recolouring = state.recolouringUntil > 0;
  if (recolouring) {
    readColours(state);
    // The colours are read once more on the first frame after they have eased, however late it comes.
    if (now >= state.recolouringUntil) {
      state.recolouringUntil = 0;
    }
  }
  const moving = now < state.until;
  if (moving || recolouring || !state.restDrawn) {
    // The bar may have leaned the dots in this frame already, drawing them as they are seen now.
    if (now !== state.drawnAt || recolouring) {
      draw(state, now);
    }
    state.restDrawn = !moving;
  }
  // Once the dots rest, the circles follow them, where nobody sees them go.
  const waiting = !moving && putCircles(state, sync.perFrame);
  pointing.follow();
  pointing.setAstray(moving || waiting);
  return moving || recolouring || waiting;
};

/**
 * Sends every dot on its way to its place in `layout`, and draws them as
 * they are seen now; tells whether the dots were drawn anew.
 */
const showIn = (
  state: State,
  parts: Parts,
  layout: HeroLayout,
  change: Change,
): boolean => {
  const now = performance.now();
  // Dots that were drawn anew, or added and removed, are put at their places.
  const fresh =
    parts.dots !== state.group ||
    parts.canvas !== state.canvas ||
    change.drawing !== state.drawing ||
    parts.dots?.children.length !== state.ways.length;
  const was = state.ways;
  ({ dots: state.group, canvas: state.canvas } = parts);
  ({ drawing: state.drawing, count: state.count } = change);
  // The dots lie on the bar, so the canvas ends a margin below it.
  state.size = { width: layout.width, height: layout.beamY + layout.beam };
  if (fresh) {
    state.put = [];
    readColours(state);
  }
  const animate = change.animate && !fresh;
  state.ways = layout.dots.map((place, index) => {
    const alpha = alphaAt(state, index);
    const way = was[index];
    return animate && way !== undefined
      ? nextWay(way, {
          place,
          alpha,
          arrives: index >= change.was && index < change.count,
          arrival: change.arrival,
          now,
        })
      : restingWay(place, alpha, now);
  });
  state.until = Math.max(0, ...state.ways.map(wayEnds));
  state.restDrawn = false;
  draw(state, now);
  return fresh;
};

/** Lets the dots that are not picked out step back, or come forward again. */
const pickIn = (
  state: State,
  fachId: string | null,
  animate: boolean,
): void => {
  state.picked = fachId;
  const now = performance.now();
  state.ways = state.ways.map((way, index) =>
    fadedTo(way, alphaAt(state, index), now, animate),
  );
  state.until = Math.max(state.until, ...state.ways.map(wayEnds));
  state.restDrawn = false;
  draw(state, now);
};

export const createDotsMotion = (): DotsMotion => {
  const state: State = {
    group: null,
    canvas: null,
    drawing: [],
    size: { width: 0, height: 0 },
    ways: [],
    looks: [],
    put: [],
    count: 0,
    picked: null,
    leaning: null,
    until: 0,
    recolouringUntil: 0,
    restDrawn: false,
    drawnAt: Number.NaN,
  };
  const pointing = createPointing(state);
  let frame = 0;

  const tick = (now: number): void => {
    frame = drawFrame(state, pointing, now) ? requestAnimationFrame(tick) : 0;
  };
  const run = (): void => {
    if (frame === 0) {
      frame = requestAnimationFrame(tick);
    }
  };
  const halt = (): void => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

  const scheme =
    typeof matchMedia === 'function'
      ? matchMedia('(prefers-color-scheme: dark)')
      : null;
  const onScheme = (): void => {
    state.recolouringUntil = performance.now() + sync.recolouringMs;
    run();
  };
  // A canvas keeps the pixels it was drawn with, so it is drawn again for a screen of another density.
  let resolution: MediaQueryList | null = null;
  const unwatchResolution = (): void => {
    resolution?.removeEventListener('change', onResolution);
    resolution = null;
  };
  const watchResolution = (): void => {
    if (resolution === null && typeof matchMedia === 'function') {
      resolution = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      resolution.addEventListener('change', onResolution);
    }
  };
  const onResolution = (): void => {
    unwatchResolution();
    watchResolution();
    state.restDrawn = false;
    run();
  };

  return {
    show: (parts, layout, change) => {
      halt();
      scheme?.addEventListener('change', onScheme);
      watchResolution();
      if (showIn(state, parts, layout, change)) {
        pointing.reset();
      }
      // The circles go to their places only once the dots rest.
      pointing.setAstray(true);
      pointing.watch();
      run();
    },
    pick: (fachId, animate) => {
      if (fachId !== state.picked) {
        pickIn(state, fachId, animate);
        run();
      }
    },
    lean: (next) => {
      state.leaning = next;
      draw(state, frameTime());
    },
    stop: () => {
      halt();
      scheme?.removeEventListener('change', onScheme);
      unwatchResolution();
      pointing.stop();
    },
  };
};

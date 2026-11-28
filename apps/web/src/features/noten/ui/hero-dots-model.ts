import type { HeroDot } from './hero-layout.ts';

/**
 * How each dot of the hero moves, as a function of time, without the page:
 * hero-dots-motion.ts asks where every dot is seen on each frame and draws
 * it there. When the day the Verlauf shows changes, a dot grows, shrinks and
 * moves from where it is seen to its new place, size and place together; a
 * Note that arrives drops onto the bar; a dot that leaves, or steps back
 * while another Fach is picked out, fades.
 */

const landing = {
  /** A dot the Verlauf brings back only drops the last bit. */
  drop: 44,
  dropDuration: 260,
  fallDuration: 300,
  /** A longer fall takes longer, by the root of its height. */
  perRoot: 14,
  /** A dot fades in during the first quarter of its way. */
  fadeUntil: 0.25,
} as const;

const moving = {
  duration: 260,
  /** How fast a dot lets go of where it was seen: it halves the way left this many times. */
  halvings: 10,
} as const;

const fading = {
  duration: 180,
  /** How much of a dot is seen while the Noten of another Fach are picked out. */
  stepBack: 0.2,
} as const;

/** The control points of the easing curves, as `cubic-bezier()` in CSS takes them. */
const curves = {
  /** A falling dot gathers speed, as on every other ruler. */
  fall: { x1: 0.5, y1: 0, x2: 1, y2: 0.55 },
  /** The `ease` of CSS, which the dots' fades used as a transition. */
  fade: { x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 },
} as const;

const solving = { steps: 8, epsilon: 1e-6, flat: 1e-6, halvings: 30 } as const;

/** One coordinate of a cubic Bézier curve from 0 to 1 through `p1` and `p2`, and its slope. */
const bezier = (p1: number, p2: number) => {
  const degree = 3;
  const c = degree * p1;
  const b = degree * (p2 - p1) - c;
  const a = 1 - c - b;
  return {
    at: (t: number): number => ((a * t + b) * t + c) * t,
    slope: (t: number): number => (degree * a * t + 2 * b) * t + c,
  };
};

/** The parameter at which `curve` reaches `x`: Newton's steps, or halving the interval where they do not settle. */
const solve = (curve: ReturnType<typeof bezier>, x: number): number => {
  let t = x;
  for (let step = 0; step < solving.steps; step += 1) {
    const error = curve.at(t) - x;
    if (Math.abs(error) < solving.epsilon) {
      return t;
    }
    const slope = curve.slope(t);
    if (Math.abs(slope) < solving.flat) {
      break;
    }
    t -= error / slope;
  }
  let low = 0;
  let high = 1;
  t = x;
  for (let step = 0; step < solving.halvings; step += 1) {
    if (curve.at(t) < x) {
      low = t;
    } else {
      high = t;
    }
    t = (low + high) / 2;
  }
  return t;
};

/** The easing curve `cubic-bezier(x1, y1, x2, y2)` of CSS, as a function of the share of time gone. */
const cubicBezier = ({
  x1,
  y1,
  x2,
  y2,
}: {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}) => {
  const xs = bezier(x1, x2);
  const ys = bezier(y1, y2);
  return (x: number): number =>
    x <= 0 || x >= 1 ? Math.min(1, Math.max(0, x)) : ys.at(solve(xs, x));
};

const fallEasing = cubicBezier(curves.fall);
const fadeEasing = cubicBezier(curves.fade);

/** How a Note that appears arrives: `fall` from the figure's top, `drop` the last bit only. */
export type Arrival = 'fall' | 'drop';

/** How far a dot is drawn away from its place, and how much larger. */
type Hold = {
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
};

const none: Hold = { dx: 0, dy: 0, scale: 1 };

type Landing = {
  readonly since: number;
  readonly duration: number;
  readonly height: number;
};

type Fade = {
  readonly from: number;
  readonly to: number;
  readonly since: number;
};

/** One dot's way: from where it was seen at `since` to `place`, landing and fading on top. */
export type DotWay = {
  readonly place: HeroDot;
  readonly hold: Hold;
  readonly since: number;
  readonly landing: Landing | null;
  readonly fade: Fade;
};

/** Where and how strongly a dot is seen. */
export type SeenDot = HeroDot & { readonly alpha: number };

/** What is left of `hold` after `elapsed` milliseconds: it eases out to nothing. */
const holdAfter = (hold: Hold, elapsed: number): Hold => {
  if (hold === none || elapsed >= moving.duration) {
    return none;
  }
  // A frame's time can lie before the change that started the way; the dot is then still where it was seen.
  const left =
    2 ** ((-moving.halvings * Math.max(0, elapsed)) / moving.duration);
  return {
    dx: hold.dx * left,
    dy: hold.dy * left,
    scale: 1 + (hold.scale - 1) * left,
  };
};

/** The hold that draws a dot whose place is `to` at `seen`. */
const holdAt = (seen: HeroDot, to: HeroDot): Hold =>
  seen.x === to.x && seen.y === to.y && seen.r === to.r
    ? none
    : {
        dx: seen.x - to.x,
        dy: seen.y - to.y,
        scale: to.r > 0 ? seen.r / to.r : 1,
      };

/** How far a landing dot is still above its place, and how much of it is seen. */
const landingAt = (
  land: Landing | null,
  now: number,
): { readonly dy: number; readonly alpha: number } => {
  if (land === null || now - land.since >= land.duration) {
    return { dy: 0, alpha: 1 };
  }
  const gone = fallEasing(Math.max(0, now - land.since) / land.duration);
  return {
    dy: -land.height * (1 - gone),
    alpha: Math.min(1, gone / landing.fadeUntil),
  };
};

const fadeAt = (fade: Fade, now: number): number => {
  const share = (now - fade.since) / fading.duration;
  return share >= 1
    ? fade.to
    : fade.from + (fade.to - fade.from) * fadeEasing(Math.max(0, share));
};

/** Where a dot is seen at `now` without its landing. */
const heldAt = (way: DotWay, now: number): HeroDot => {
  const hold = holdAfter(way.hold, now - way.since);
  return hold === none
    ? way.place
    : {
        x: way.place.x + hold.dx,
        y: way.place.y + hold.dy,
        r: way.place.r * hold.scale,
      };
};

/** Where and how strongly a dot is seen at `now`. */
export const seenAt = (way: DotWay, now: number): SeenDot => {
  const held = heldAt(way, now);
  const land = landingAt(way.landing, now);
  return {
    x: held.x,
    y: held.y + land.dy,
    r: held.r,
    alpha: fadeAt(way.fade, now) * land.alpha,
  };
};

/** When a dot's way has ended: from then on it is seen at its place. */
export const wayEnds = (way: DotWay): number =>
  Math.max(
    way.hold === none ? 0 : way.since + moving.duration,
    way.landing === null ? 0 : way.landing.since + way.landing.duration,
    way.fade.from === way.fade.to ? 0 : way.fade.since + fading.duration,
  );

/** How much of a dot is seen once it has arrived. */
export const alphaOf = ({
  shown,
  fachId,
  pick,
}: {
  readonly shown: boolean;
  readonly fachId: string;
  readonly pick: string | null;
}): number => {
  if (!shown) {
    return 0;
  }
  return pick === null || pick === fachId ? 1 : fading.stepBack;
};

const landingFrom = (
  place: HeroDot,
  arrival: Arrival,
  now: number,
): Landing => {
  // A falling dot starts at the figure's top edge, so it never crosses the head of the page.
  const height = arrival === 'fall' ? place.y + place.r : landing.drop;
  return {
    since: now,
    height,
    duration:
      arrival === 'fall'
        ? landing.fallDuration + Math.sqrt(height) * landing.perRoot
        : landing.dropDuration,
  };
};

/** A dot seen at its place, as strongly as `alpha`, without motion. */
export const restingWay = (
  place: HeroDot,
  alpha: number,
  now: number,
): DotWay => ({
  place,
  hold: none,
  since: now,
  landing: null,
  fade: { from: alpha, to: alpha, since: now },
});

/**
 * The way of a dot that should now be seen as strongly as `alpha`: with
 * `animate` it fades there from how it is seen, otherwise it is at once.
 */
export const fadedTo = (
  way: DotWay,
  alpha: number,
  now: number,
  animate = true,
): DotWay => {
  if (way.fade.to === alpha && (animate || way.fade.from === alpha)) {
    return way;
  }
  const from = animate ? fadeAt(way.fade, now) : alpha;
  return { ...way, fade: { from, to: alpha, since: now } };
};

/**
 * The way of a dot that was on `way` until `now`, when its place became
 * `place` and it should be seen as strongly as `alpha`. A dot that
 * `arrives` lands; one that leaves while it still lands goes on from where
 * and as strongly as it is seen.
 */
export const nextWay = (
  way: DotWay,
  {
    place,
    alpha,
    arrives,
    arrival,
    now,
  }: {
    readonly place: HeroDot;
    readonly alpha: number;
    readonly arrives: boolean;
    readonly arrival: Arrival;
    readonly now: number;
  },
): DotWay => {
  if (arrives) {
    return {
      ...restingWay(place, alpha, now),
      landing: landingFrom(place, arrival, now),
    };
  }
  const stillLanding =
    way.landing !== null && now - way.landing.since < way.landing.duration
      ? way.landing
      : null;
  if (stillLanding !== null && alpha === 0) {
    const seen = seenAt(way, now);
    return {
      place,
      hold: holdAt(seen, place),
      since: now,
      landing: null,
      fade: { from: seen.alpha, to: 0, since: now },
    };
  }
  return fadedTo(
    {
      place,
      hold: holdAt(heldAt(way, now), place),
      since: now,
      landing: stillLanding,
      fade: way.fade,
    },
    alpha,
    now,
  );
};

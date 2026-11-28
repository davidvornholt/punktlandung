import { describe, expect, it } from 'bun:test';
import {
  alphaOf,
  type DotWay,
  fadedTo,
  nextWay,
  restingWay,
  type SeenDot,
  seenAt,
  wayEnds,
} from './hero-dots-model.ts';

const small = { x: 10, y: 50, r: 2.4 };
const large = { x: 30, y: 40, r: 6 };
const change = {
  alpha: 1,
  arrives: false,
  arrival: 'drop',
  now: 1000,
} as const;

/** `dot` without the last digits that floating point arithmetic leaves behind. */
const rounded = (dot: SeenDot) =>
  Object.fromEntries(
    Object.entries(dot).map(([key, value]) => [key, Number(value.toFixed(9))]),
  );

/** Where `way` is seen on every millisecond from `from` to `to`. */
const seenFrom = (way: DotWay, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, step) => seenAt(way, from + step));

describe('nextWay', () => {
  it('lässt einen Punkt Größe und Platz zugleich ändern, vom ersten Frame an', () => {
    const way = nextWay(restingWay(small, 1, 0), { ...change, place: large });
    const [first, second] = seenFrom(way, 1000, 1016).filter(
      (_, index) => index % 16 === 0,
    );

    expect(rounded(seenAt(way, 1000))).toEqual({ ...small, alpha: 1 });
    expect(second?.r).toBeGreaterThan(first?.r ?? 0);
    expect(second?.x).toBeGreaterThan(first?.x ?? 0);
    expect(rounded(seenAt(way, wayEnds(way)))).toEqual({ ...large, alpha: 1 });
  });

  it('zeichnet einen Punkt nie größer, als er war oder wird, auch nicht in einem Frame, der vor der Änderung beginnt', () => {
    const towards = nextWay(restingWay(small, 1, 0), {
      ...change,
      place: large,
    });
    // Turned back halfway, the dot shrinks from where it is seen.
    const back = nextWay(towards, { ...change, now: 1060, place: small });
    const radii = [
      ...seenFrom(towards, 990, 1060),
      ...seenFrom(back, 1040, 1400),
    ].map((dot) => dot.r);

    expect(Math.max(...radii)).toBeLessThanOrEqual(large.r + 1e-9);
    expect(Math.min(...radii)).toBeGreaterThanOrEqual(small.r - 1e-9);
    expect(rounded(seenAt(back, 1040))).toEqual(rounded(seenAt(towards, 1060)));
  });

  it('lässt einen landenden Punkt weiter einblenden, wenn die nächste Note landet', () => {
    const landing = nextWay(restingWay(small, 0, 0), {
      ...change,
      arrives: true,
      place: small,
    });
    const halfway = seenAt(landing, 1020);
    const next = nextWay(landing, { ...change, now: 1020, place: large });

    expect(halfway.alpha).toBeGreaterThan(0);
    expect(halfway.alpha).toBeLessThan(1);
    expect(seenAt(next, 1020).alpha).toBeCloseTo(halfway.alpha, 6);
    expect(seenAt(next, 1040).alpha).toBeGreaterThan(halfway.alpha);
  });

  it('blendet einen Punkt, der mitten im Landen geht, von dort aus, wo und wie stark er zu sehen ist', () => {
    const landing = nextWay(restingWay(small, 0, 0), {
      ...change,
      arrives: true,
      place: small,
    });
    const seen = seenAt(landing, 1100);
    const gone = nextWay(landing, {
      ...change,
      alpha: 0,
      now: 1100,
      place: small,
    });

    expect(rounded(seenAt(gone, 1100))).toEqual(rounded(seen));
    expect(seenAt(gone, 1150).alpha).toBeLessThan(seen.alpha);
    expect(seenAt(gone, 1150).y).toBeGreaterThan(seen.y);
    expect(rounded(seenAt(gone, wayEnds(gone)))).toEqual({
      ...small,
      alpha: 0,
    });
  });

  it('lässt eine Note, die fällt, am oberen Rand der Figur beginnen', () => {
    const way = nextWay(restingWay(small, 0, 0), {
      ...change,
      arrives: true,
      arrival: 'fall',
      place: small,
    });

    expect(rounded(seenAt(way, 1000))).toEqual({
      ...small,
      y: -small.r,
      alpha: 0,
    });
    expect(rounded(seenAt(way, wayEnds(way)))).toEqual({ ...small, alpha: 1 });
  });
});

describe('fadedTo', () => {
  it('lässt die übrigen Noten zurücktreten, sanft oder sofort', () => {
    const resting = restingWay(small, 1, 0);
    const back = alphaOf({ shown: true, fachId: 'englisch', pick: 'deutsch' });

    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(1);
    expect(seenAt(fadedTo(resting, back, 100), 100).alpha).toBe(1);
    expect(seenAt(fadedTo(resting, back, 100), 400).alpha).toBe(back);
    expect(seenAt(fadedTo(resting, back, 100, false), 100).alpha).toBe(back);
    expect(fadedTo(resting, 1, 100)).toBe(resting);
  });
});

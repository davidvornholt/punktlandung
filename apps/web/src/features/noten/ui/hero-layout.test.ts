import { describe, expect, it } from 'bun:test';
import { standardgewichtung } from '#/shared/noten/fach-gewichtung.ts';
import { tenths } from '#/shared/ui/ruler/geometry.ts';
import { punkteScale } from '#/shared/ui/ruler/scale.ts';
import { calculateTrend } from '../services/trend-calculation.ts';
import {
  type HeroDot,
  type HeroNote,
  heroDayLayout,
  heroLayout,
  heroNotesAfter,
} from './hero-layout.ts';

/** Three school years: many light Noten in the old ones, a few heavy ones in the current one. */
const notes: ReadonlyArray<HeroNote> = [
  ...Array.from({ length: 120 }, (_, index) => ({
    punkte: 4 + ((index * 7) % 11) + (index % 3) * 0.25,
    mass: 1 / 160,
  })),
  ...Array.from({ length: 10 }, (_, index) => ({
    punkte: 8 + ((index * 5) % 6),
    mass: index % 2 === 0 ? 1 / 40 : 1 / 80,
  })),
];

const desktop = 1200;
const phone = 390;

/** Where the fulcrum is drawn for a Schnitt of `punkte`. */
const placeOf = (punkte: number, pitch: number): number =>
  punkteScale.unitOf(punkte) * pitch;

/** The share of a unit a pile may take, as the layout has it. */
const columnShare = 0.74;

/** How far a dot may lie beside its own value: as far as its pile's width lets it. */
const reachOf = (r: number, pitch: number): number =>
  Math.max(0, (pitch * columnShare) / 2 - r) + 0.06;

/**
 * Whether the dots lie at their values once all of them move back by one
 * amount, the one that balances them, and that amount is at most a tenth of a
 * unit.
 */
const atTheirValues = (
  layout: { readonly pitch: number; readonly dots: ReadonlyArray<HeroDot> },
  values: ReadonlyArray<HeroNote>,
): boolean => {
  let lowest = Number.NEGATIVE_INFINITY;
  let highest = Number.POSITIVE_INFINITY;
  for (const [index, dot] of layout.dots.entries()) {
    const beside = dot.x - placeOf(values[index]?.punkte ?? 0, layout.pitch);
    const reach = reachOf(dot.r, layout.pitch);
    lowest = Math.max(lowest, beside - reach);
    highest = Math.min(highest, beside + reach);
  }
  const most = layout.pitch / 10;
  return lowest <= highest && lowest <= most && highest >= -most;
};

/** The dots that reach past either end of the bar. */
const offTheBar = (layout: {
  readonly width: number;
  readonly dots: ReadonlyArray<HeroDot>;
}): ReadonlyArray<HeroDot> =>
  layout.dots.filter(
    (dot) => dot.x - dot.r < -0.05 || dot.x + dot.r > layout.width + 0.05,
  );

/** Where the discs balance as drawn: the centre of their areas. */
const balanceOf = (dots: ReadonlyArray<{ x: number; r: number }>): number =>
  dots.reduce((sum, dot) => sum + dot.r ** 2 * dot.x, 0) /
  dots.reduce((sum, dot) => sum + dot.r ** 2, 0);

/** Whole Notenpunkte only, as the Kursstufe gives them. */
const wholeNotes: ReadonlyArray<HeroNote> = Array.from(
  { length: 48 },
  (_, index) => ({
    punkte: 3 + ((index * 7) % 12),
    mass: index % 5 === 0 ? 1 / 20 : 1 / 60,
  }),
);

describe('heroLayout', () => {
  for (const width of [desktop, phone]) {
    it(`legt bei ${width} px keine zwei Punkte übereinander`, () => {
      const { dots } = heroLayout(notes, width);
      const overlapping = dots.flatMap((dot, index) =>
        dots
          .slice(index + 1)
          .filter(
            (other) =>
              Math.hypot(dot.x - other.x, dot.y - other.y) <
              dot.r + other.r - 0.2,
          ),
      );
      expect(overlapping).toEqual([]);
    });

    it(`hält bei ${width} px jeden Punkt bei seinem Wert und über der Latte`, () => {
      const layout = heroLayout(notes, width);
      expect(atTheirValues(layout, notes)).toBe(true);
      const outside = layout.dots.filter(
        (dot) => dot.y + dot.r > layout.beamY + 0.25 || dot.y - dot.r < 0,
      );
      expect(outside).toEqual([]);
      expect(offTheBar(layout)).toEqual([]);
    });
  }

  it('lässt zwei gleich schwere Noten desselben Werts über ihrem Wert im Gleichgewicht', () => {
    const twins = [
      { punkte: 10, mass: 0.5 },
      { punkte: 10, mass: 0.5 },
    ];
    for (const width of [desktop, phone]) {
      const layout = heroLayout(twins, width);
      expect(
        Math.abs(balanceOf(layout.dots) - placeOf(10, layout.pitch)),
      ).toBeLessThan(0.5);
    }
  });

  it('zeichnet die Fläche eines Punkts im Verhältnis zu seinem Anteil', () => {
    const { dots } = heroLayout(notes, desktop);
    const heavy = dots.at(-2);
    const light = dots.at(-1);
    expect(heavy?.r).toBeGreaterThan(light?.r ?? 0);
    expect(((heavy?.r ?? 0) / (light?.r ?? 1)) ** 2).toBeCloseTo(2, 1);
  });

  it('legt jeden Punkt auf die Latte oder auf frühere Punkte', () => {
    const layout = heroLayout(notes, desktop);
    // A dot rests on the bar or touches a dot that landed before it and lies
    // lower: taking the later Noten away leaves nothing hanging in the air.
    const hanging = layout.dots.filter((dot, index) => {
      const onBar = Math.abs(dot.y + dot.r - layout.beamY) < 0.25;
      const onEarlier = layout.dots
        .slice(0, index)
        .some(
          (other) =>
            other.y > dot.y &&
            Math.hypot(dot.x - other.x, dot.y - other.y) < dot.r + other.r + 1,
        );
      return !(onBar || onEarlier);
    });
    expect(hanging).toEqual([]);
  });

  it('lässt die Stapel nicht über die Figur hinauswachsen', () => {
    const many = Array.from({ length: 900 }, (_, index) => ({
      punkte: 9 + (index % 3),
      mass: index < 890 ? 1 / 2000 : 1 / 20,
    }));
    const layout = heroLayout(many, desktop);
    expect(layout.beamY).toBeLessThan(420);
    const narrow = heroLayout(many, phone);
    expect(narrow.phone).toBe(true);
    expect(narrow.beamY).toBeLessThan(260);
  });

  it('lässt die Latte, wo sie heute liegt, und die Stapel darunter', () => {
    for (const width of [desktop, phone]) {
      const today = heroLayout(wholeNotes, width);
      // An earlier day: fewer Noten, and every one counts for more.
      const earlier = wholeNotes
        .slice(0, 12)
        .map((note) => ({ ...note, mass: note.mass * 4 }));
      const day = heroLayout(earlier, width, { beamY: today.beamY });
      expect(day.beamY).toBe(today.beamY);
      expect(day.height).toBe(today.height);
      const above = day.dots.filter((dot) => dot.y - dot.r < 0);
      expect(above).toEqual([]);
    }
  });

  it('schrumpft die Stapel eines Tages, bis sie unter die Latte von heute passen', () => {
    const low = heroLayout([{ punkte: 9, mass: 1 }], desktop);
    const tall = Array.from({ length: 40 }, () => ({
      punkte: 9,
      mass: 1 / 40,
    }));
    const day = heroLayout(tall, desktop, { beamY: low.beamY });
    expect(day.beamY).toBe(low.beamY);
    expect(Math.min(...day.dots.map((dot) => dot.y - dot.r))).toBeGreaterThan(
      -0.5,
    );
  });

  it('hat auch ohne Noten eine Latte mit Platz darüber', () => {
    const layout = heroLayout([], desktop);
    expect(layout.dots).toEqual([]);
    expect(layout.beamY).toBeGreaterThan(40);
    expect(layout.height).toBeGreaterThan(layout.beamY + layout.beam);
  });
});

describe('heroLayout: der Platz eines Punkts', () => {
  it('legt eine einzelne Note zwischen zwei Notenpunkten genau über das Lager', () => {
    // 2-3 im Sechsersystem sind 9,5 Notenpunkte: Mit ihr allein steht das Lager bei 9,5.
    const layout = heroLayout([{ punkte: 9.5, mass: 1 }], desktop);
    expect(layout.dots[0]?.x).toBe(tenths(placeOf(9.5, layout.pitch)));
  });

  it('legt eine Note zwischen zwei Stapeln auf deren Schultern', () => {
    const between = [9, 10, 9.5].map((punkte) => ({ punkte, mass: 1 / 3 }));
    const layout = heroLayout(between, desktop);
    const [left, right, dot] = layout.dots;
    if (left === undefined || right === undefined || dot === undefined) {
      throw new Error('three dots expected');
    }
    expect(Math.abs(dot.x - placeOf(9.5, layout.pitch))).toBeLessThanOrEqual(
      reachOf(dot.r, layout.pitch),
    );
    for (const other of [left, right]) {
      expect(
        Math.hypot(dot.x - other.x, dot.y - other.y),
      ).toBeGreaterThanOrEqual(dot.r + other.r - 0.2);
    }
    // The two under it lie on the bar over their own Notenpunkte, as without it.
    expect([left.x, right.x]).toEqual([
      placeOf(9, layout.pitch),
      placeOf(10, layout.pitch),
    ]);
    expect([left.y + left.r, right.y + right.r]).toEqual([
      layout.beamY,
      layout.beamY,
    ]);
    expect(dot.y).toBeLessThan(left.y);
  });

  it('lässt die Noten an den Enden der Latte auf der Latte, auch neben einer, die kaum zählt', () => {
    // A Note that doesn't count, or barely, is still drawn, so these can't balance exactly.
    const cases: ReadonlyArray<ReadonlyArray<HeroNote>> = [
      [
        { punkte: 0, mass: 0 },
        { punkte: 15, mass: 1 },
      ],
      [
        { punkte: 15, mass: 0 },
        { punkte: 0, mass: 1 },
      ],
      [
        ...Array.from({ length: 5 }, () => ({ punkte: 0, mass: 0.1 })),
        { punkte: 15, mass: 0.5 },
      ],
    ];
    for (const ends of cases) {
      for (const width of [desktop, phone, 334, 345]) {
        const layout = heroLayout(ends, width);
        expect(offTheBar(layout)).toEqual([]);
        expect(atTheirValues(layout, ends)).toBe(true);
      }
    }
  });

  it('legt ganze Notenpunkte wie zuvor in ihre Stapel', () => {
    // Positions the layout gave these Noten while it still piled by whole
    // column, all moved by the same bit sideways so that they balance.
    const wide = heroLayout(wholeNotes, desktop);
    expect([wide.beamY, wide.height]).toEqual([131, 363]);
    expect([0, 5, 17, 30, 47].map((index) => wide.dots[index])).toEqual([
      { x: 263.6, y: 108.5, r: 22.5 },
      { x: 1088.6, y: 108.5, r: 22.5 },
      { x: 1074.1, y: 75.5, r: 13 },
      { x: 718.6, y: 65.4, r: 22.5 },
      { x: 624.1, y: 35, r: 13 },
    ]);
    const narrow = heroLayout(wholeNotes, phone);
    expect([narrow.beamY, narrow.height]).toEqual([73, 243]);
    expect([0, 5, 17, 30, 47].map((index) => narrow.dots[index])).toEqual([
      { x: 85.8, y: 62.5, r: 10.5 },
      { x: 353.9, y: 62.5, r: 10.5 },
      { x: 351.4, y: 45.6, r: 6.1 },
      { x: 232.1, y: 37.5, r: 10.5 },
      { x: 205.2, y: 20.6, r: 6.1 },
    ]);
  });
});

/** The Verlauf of Noten given as Fach, date and Notenpunkte, all Klausuren of one Halbjahr. */
const trendOf = (
  rows: ReadonlyArray<readonly [string, string, number]>,
): ReturnType<typeof calculateTrend> =>
  calculateTrend(
    rows.map(([fach, date, notenpunkte]) => ({
      id: `${fach}-${date}`,
      date,
      notenpunkte,
      notenwert: notenpunkte,
      notensystem: 'punkte',
      individualGewichtung: 1,
      fachId: fach,
      fachSnapshotId: fach,
      fachShortName: fach,
      fachName: fach,
      leistungsart: 'klausur',
      fachGewichtung: standardgewichtung,
      halbjahrId: 'hj-1',
      klassenstufe: 'J1',
      half: 1,
    })),
  );

describe('heroDayLayout', () => {
  /*
   * Fach A gets 0 Notenpunkte, Fach B 12, then Fach A another 0. On the day
   * of the second Note the Schnitt is 6, and the two dots must balance there,
   * not at the 8 that today's sizes of ¼ and ½ would give.
   */
  const entries = trendOf([
    ['A', '2026-09-01', 0],
    ['B', '2026-09-02', 12],
    ['A', '2026-09-03', 0],
  ]);
  const today = heroLayout(heroNotesAfter(entries, entries.length), desktop);

  it('lässt die Punkte jedes Tages dort im Gleichgewicht, wo sein Schnitt steht', () => {
    for (const [index, entry] of entries.entries()) {
      const count = index + 1;
      const layout = heroDayLayout({ count, entries, today, width: desktop });
      const shown = layout.dots.slice(0, count);
      const area = shown.reduce((sum, dot) => sum + dot.r ** 2, 0);
      const balance =
        shown.reduce(
          (sum, dot, at) => sum + dot.r ** 2 * (entries[at]?.punkte ?? 0),
          0,
        ) / area;
      expect(balance).toBeCloseTo(entry.schnitt ?? 0, 1);
    }
  });

  it('zeichnet die Scheiben jedes Tages so, dass sie über dem Lager im Gleichgewicht sind', () => {
    // Repeated values grow piles, and a pile grows to both sides only as room allows.
    const repeated = trendOf([
      ['A', '2026-09-01', 10],
      ['A', '2026-09-02', 10],
      ['B', '2026-09-03', 7],
      ['A', '2026-09-04', 10],
      ['B', '2026-09-05', 7],
      ['C', '2026-09-06', 13],
      ['B', '2026-09-07', 7],
      ['C', '2026-09-08', 13],
      ['A', '2026-09-09', 10],
    ]);
    // Four light Noten whose radius rounds up as drawn, against one heavy one.
    const rounded = trendOf([
      ['A', '2026-09-01', 0],
      ['A', '2026-09-02', 0],
      ['B', '2026-09-03', 15],
      ['A', '2026-09-04', 0],
      ['A', '2026-09-05', 0],
    ]);
    for (const verlauf of [repeated, rounded]) {
      for (const width of [desktop, phone]) {
        const now = heroLayout(heroNotesAfter(verlauf, verlauf.length), width);
        for (const [index, entry] of verlauf.entries()) {
          const count = index + 1;
          const layout = heroDayLayout({
            count,
            entries: verlauf,
            today: now,
            width,
          });
          // Where the figure draws the fulcrum: at the day's Schnitt.
          const fulcrum = placeOf(entry.schnitt ?? 0, layout.pitch);
          expect(
            Math.abs(balanceOf(layout.dots.slice(0, count)) - fulcrum),
          ).toBeLessThan(1);
        }
      }
    }
  });

  it('behält die Höhe von heute und legt die späteren Noten auf ihren Platz von heute', () => {
    const layout = heroDayLayout({ count: 1, entries, today, width: desktop });
    expect(layout.height).toBe(today.height);
    expect(layout.beamY).toBe(today.beamY);
    expect(layout.dots.slice(1)).toEqual(today.dots.slice(1));
    // Alone, the first Note is the whole Schnitt: it is drawn larger than today.
    expect(layout.dots[0]?.r).toBeGreaterThan(today.dots[0]?.r ?? 0);
  });

  it('ist heute die Figur von heute', () => {
    expect(
      heroDayLayout({ count: entries.length, entries, today, width: desktop }),
    ).toBe(today);
  });
});

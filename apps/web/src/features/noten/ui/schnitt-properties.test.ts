import { describe, expect, it } from 'bun:test';
import {
  fachAverage,
  leistungsanteile,
} from '#/shared/noten/fach-aggregation.ts';
import { standardgewichtung } from '#/shared/noten/fach-gewichtung.ts';
import {
  type Fachgewichtung,
  type Leistungsart,
  leistungsarten,
} from '#/shared/noten/notenwert.ts';
import { halbjahresnote, jahresnote } from '#/shared/noten/zeugnisnote.ts';
import type { Leistung } from '../services/noten-service.ts';
import {
  calculateTrend,
  gesamtschnitt,
  noteMasses,
  type TrendNote,
} from '../services/trend-calculation.ts';
import { standingOf } from './leistung-model.ts';
import { createTrendTextModel } from './trend-text-model.ts';

/*
 * What has to hold for the averages of any Fach, checked on made-up ones: with
 * a Wertungsbereich that counts 0 %, with one Note or none, and with averages
 * that lie exactly between two marks. Every run checks the same ones.
 */

type Graded = Extract<Leistung, { readonly status: 'graded' }>;
type Fach = {
  readonly gewichtung: Fachgewichtung;
  readonly noten: ReadonlyArray<Graded>;
};

const today = '2026-11-26';
const digits = 9;
const notAFigure = /NaN|Infinity|undefined/u;

/** The Lehmer generator: a fixed row of numbers that look random. */
const generator = (seed: number) => {
  let state = seed;
  return <T>(choices: ReadonlyArray<T>): T => {
    state = (state * 48_271) % 2_147_483_647;
    return choices[state % choices.length] as T;
  };
};

const madeUpFaecher = (count: number): ReadonlyArray<Fach> => {
  const pick = generator(2026);
  const weights = [0.25, 0.5, 1, 1, 2, 3, 4];
  const shares = [0, 1, 1, 2, 3, 40, 60];
  return Array.from({ length: count }, (_, fach): Fach => {
    const einzeln = () =>
      ({ gewicht: pick(weights), sammlung: 'einzeln' }) as const;
    const klausur = einzeln();
    const schriftlich = pick(shares);
    const gewichtung: Fachgewichtung = {
      verhaeltnis: pick([true, false])
        ? {
            schriftlich,
            muendlich: schriftlich === 0 ? 1 : pick(shares),
          }
        : null,
      arten: {
        klausur,
        gfs: einzeln(),
        test: pick([einzeln(), { ...klausur, sammlung: 'gesammelt' }]),
        muendlich: einzeln(),
        sonstige: einzeln(),
      },
    };
    return {
      gewichtung,
      noten: Array.from({ length: pick([0, 1, 2, 3, 4]) }, (__, index) => ({
        id: `${fach}-${index}`,
        datum: '2026-10-01',
        fachId: `${fach}`,
        fachName: 'Physik',
        fachKuerzel: 'Ph',
        gewicht: pick(weights),
        gewichtung,
        kind: pick(leistungsarten),
        notiz: null,
        status: 'graded',
        wert: pick([1, 1.5, 2, 2.25, 3, 4, 5, 6]),
      })),
    };
  });
};

const schnittOf = ({ gewichtung, noten }: Fach): number | null =>
  fachAverage(
    noten.map((note) => ({
      notenwert: note.wert,
      individualGewichtung: note.gewicht,
      leistungsart: note.kind,
    })),
    gewichtung,
  );

const anteileOf = ({ gewichtung, noten }: Fach): ReadonlyMap<string, number> =>
  leistungsanteile(
    noten.map((note) => ({
      id: note.id,
      individualGewichtung: note.gewicht,
      leistungsart: note.kind,
    })),
    gewichtung,
  );

const trendNoten = ({ noten }: Fach): ReadonlyArray<TrendNote> =>
  noten.map((note) => ({
    id: note.id,
    date: note.datum,
    notenpunkte: note.wert,
    notenwert: note.wert,
    notensystem: 'punkte',
    individualGewichtung: note.gewicht,
    fachId: note.fachId,
    fachSnapshotId: note.fachId,
    fachShortName: note.fachKuerzel,
    fachName: note.fachName,
    leistungsart: note.kind,
    fachGewichtung: note.gewichtung,
    halbjahrId: 'hj-1',
    klassenstufe: 'J1',
    half: 1,
  }));

type Balanced = {
  readonly schriftlich: number;
  readonly muendlich: number;
  /** How far the two Noten of each Bereich lie from the average. */
  readonly klausuren: readonly [number, number];
  readonly gespraeche: readonly [number, number];
};

const secondWeight = 4;
const offsets = [-1, -0.5, -0.25, 0.25, 0.5, 1];
const pairs = offsets.flatMap((first) =>
  offsets.map((second) => [first, second] as const),
);
const sumOf = ([first, second]: readonly [number, number]): number =>
  first + secondWeight * second;

/** Every Fach of two Klausuren and two mündliche Noten whose offsets cancel out exactly. */
const balancedFaecher: ReadonlyArray<Balanced> = [1, 2, 3].flatMap(
  (schriftlich) =>
    [1, 2, 3].flatMap((muendlich) =>
      pairs.flatMap((klausuren) =>
        pairs
          .filter(
            (gespraeche) =>
              schriftlich * sumOf(klausuren) + muendlich * sumOf(gespraeche) ===
              0,
          )
          .map((gespraeche) => ({
            schriftlich,
            muendlich,
            klausuren,
            gespraeche,
          })),
      ),
    ),
);

/** The computed Fachschnitt of a Fach whose exact one is `exact`. */
const balancedSchnitt = (exact: number, fach: Balanced): number => {
  const { gespraeche, klausuren, muendlich, schriftlich } = fach;
  const noten = (
    leistungsart: Leistungsart,
    [first, second]: readonly [number, number],
  ) => [
    { leistungsart, notenwert: exact + first, individualGewichtung: 1 },
    {
      leistungsart,
      notenwert: exact + second,
      individualGewichtung: secondWeight,
    },
  ];
  return (
    fachAverage(
      [...noten('klausur', klausuren), ...noten('muendlich', gespraeche)],
      { ...standardgewichtung, verhaeltnis: { schriftlich, muendlich } },
    ) ?? Number.NaN
  );
};

describe('jedes erdachte Fach', () => {
  it('hat genau dann einen Fachschnitt, wenn eine Note zählt, und er ist die Summe der Anteile', () => {
    for (const fach of madeUpFaecher(3000)) {
      const anteile = anteileOf(fach);
      const counts = [...anteile.values()].some((anteil) => anteil > 0);
      const sum = fach.noten.reduce(
        (total, note) => total + note.wert * (anteile.get(note.id) ?? 0),
        0,
      );
      expect(schnittOf(fach) ?? 'none', JSON.stringify(fach)).toEqual(
        counts ? expect.closeTo(sum, digits) : 'none',
      );
    }
  });

  it('sagt über jede Note, was ihr Anteil sagt', () => {
    for (const fach of madeUpFaecher(1500)) {
      const anteile = anteileOf(fach);
      const counted = [...anteile.values()].filter((anteil) => anteil > 0);
      for (const leistung of fach.noten) {
        const alone = counted.length === 1 ? 'alone' : 'placed';
        const { kind } = standingOf({
          gewichtung: fach.gewichtung,
          leistung,
          leistungen: fach.noten,
          system: 'sechser',
          today,
        });
        expect(kind, JSON.stringify(fach)).toBe(
          anteile.get(leistung.id) === 0 ? 'weightless' : alone,
        );
      }
    }
  });
});

describe('ein Fachschnitt genau zwischen zwei Zeugnisnoten', () => {
  it('rundet bei jeder Gewichtung zur höheren Zahl', () => {
    for (const fach of balancedFaecher) {
      const failure = JSON.stringify(fach);
      expect(jahresnote(balancedSchnitt(2.5, fach)), failure).toEqual({
        note: 3,
        grenzfall: true,
      });
      expect(
        halbjahresnote(balancedSchnitt(4.5, fach), 'punkte'),
        failure,
      ).toBe(5);
      expect(
        halbjahresnote(balancedSchnitt(2.375, fach), 'sechser'),
        failure,
      ).toBe(2.5);
    }
  });
});

describe('der Verlauf über erdachte Fächer', () => {
  it('zeigt nach jeder Note eine Zahl oder einen Strich, zuletzt den Gesamtschnitt', () => {
    const faecher = madeUpFaecher(2000);
    for (let index = 0; index + 1 < faecher.length; index += 2) {
      const noten = faecher.slice(index, index + 2).flatMap(trendNoten);
      const trend = calculateTrend(noten);
      const schnitt = gesamtschnitt(noten);
      const masses = noteMasses(noten);
      const sum = noten.reduce(
        (total, note) => total + note.notenpunkte * (masses.get(note.id) ?? 0),
        0,
      );
      const failure = JSON.stringify(faecher.slice(index, index + 2));
      expect(schnitt ?? 0, failure).toBeCloseTo(sum, digits);
      expect(trend.at(-1)?.schnitt ?? 0, failure).toBeCloseTo(sum, 1);
      expect(JSON.stringify(createTrendTextModel(trend)), failure).not.toMatch(
        notAFigure,
      );
    }
  });
});

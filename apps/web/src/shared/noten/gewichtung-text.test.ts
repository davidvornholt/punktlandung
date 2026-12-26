import { describe, expect, it } from 'bun:test';

import { standardgewichtung } from './fach-gewichtung.ts';
import { gewichtungsSaetze, verhaeltnisProzent } from './gewichtung-text.ts';

describe('verhaeltnisProzent', () => {
  it('normalisiert jede Schreibweise derselben Verkündung', () => {
    expect(verhaeltnisProzent({ schriftlich: 3, muendlich: 1 })).toEqual({
      schriftlich: 75,
      muendlich: 25,
    });
    expect(verhaeltnisProzent({ schriftlich: 60, muendlich: 40 })).toEqual({
      schriftlich: 60,
      muendlich: 40,
    });
  });

  it('ergänzt sich auch bei krummen Verhältnissen auf 100', () => {
    const prozent = verhaeltnisProzent({ schriftlich: 2, muendlich: 1 });
    expect(prozent.schriftlich + prozent.muendlich).toBe(100);
  });
});

describe('gewichtungsSaetze', () => {
  it('nennt die Standardregeln, die die Lehrkraft verkündet hat', () => {
    expect(gewichtungsSaetze(standardgewichtung)).toEqual([
      'Alle Noten in einer Liste',
      'eine GFS zählt wie eine Klausur',
      'alle Tests zusammen zählen wie eine Klausur',
      'Sonstiges zählt wie eine mündliche Note',
    ]);
  });

  it('führt die Aufteilung als ganze Prozente an', () => {
    const [aufteilung] = gewichtungsSaetze({
      ...standardgewichtung,
      verhaeltnis: { schriftlich: 3, muendlich: 1 },
    });
    expect(aufteilung).toBe('Schriftlich 75\u00a0% : mündlich 25\u00a0%');
  });

  it('beschreibt abweichende Gewichte statt sie zu verschweigen', () => {
    const saetze = gewichtungsSaetze({
      ...standardgewichtung,
      arten: {
        ...standardgewichtung.arten,
        klausur: { gewicht: 2, sammlung: 'einzeln' },
      },
    });
    expect(saetze).toContain('Klausuren zählen doppelt');
    // Die GFS folgt der Klausur nicht mehr und sagt das auch.
    expect(saetze).not.toContain('eine GFS zählt wie eine Klausur');
  });
});

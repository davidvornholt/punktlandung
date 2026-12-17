import { describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import { DatabaseError, type Pool } from 'pg';
import {
  createHalbjahr,
  listHalbjahre,
  updateHalbjahr,
} from '#/features/halbjahre/services/halbjahr-service.ts';
import { migrateDatabase } from '../src/shared/db/migrate.ts';
import {
  countRows,
  firstHalbjahr,
  secondHalbjahr,
  withFach,
} from './halbjahr-fachstand-test-helpers.ts';
import { withPostgresTestDatabase } from './postgres-test-database.ts';

const exclusionViolation = '23P01';

const insertTerm = (
  pool: Pool,
  term: {
    readonly id: string;
    readonly klassenstufe: string;
    readonly schoolYear: string;
    readonly half: 1 | 2;
    readonly system: 'sechser' | 'punkte';
  },
) =>
  pool.query(
    `INSERT INTO term (
       id, klassenstufe, school_year, half, system, starts_on, ends_on
     ) VALUES ($1, $2, $3, $4, $5, '2026-09-14', '2027-01-29')`,
    [term.id, term.klassenstufe, term.schoolYear, term.half, term.system],
  );

/** Liefert den Postgres-Fehler einer Anweisung, die scheitern muss. */
const rejection = async (
  statement: Promise<unknown>,
): Promise<DatabaseError> => {
  try {
    await statement;
  } catch (error) {
    if (error instanceof DatabaseError) {
      return error;
    }
    throw error;
  }
  throw new Error('Die Datenbank hätte die Anweisung ablehnen müssen.');
};

describe('Eine Klassenstufe je Schuljahr beim Speichern', () => {
  it('lehnt beim Anlegen ein Halbjahr mit abweichender Klassenstufe ab', () =>
    withFach(async (provided, pool) => {
      await provided(createHalbjahr(firstHalbjahr));

      const error = await provided(
        Effect.flip(createHalbjahr({ ...secondHalbjahr, klassenstufe: 'J1' })),
      );

      expect(error._tag).toBe('KlassenstufeDiffersInSchoolYear');
      expect(error.message).toBe(
        'Das 1. Halbjahr 2026/27 gehört zur Klasse 10. Beide Halbjahre eines Schuljahrs haben dieselbe Klassenstufe; wähle auch hier Klasse 10.',
      );
      expect(await countRows(pool, 'term', firstHalbjahr.schoolYear)).toBe(1);

      await provided(createHalbjahr(secondHalbjahr));
      expect(await countRows(pool, 'term', firstHalbjahr.schoolYear)).toBe(2);
    }));

  it('meldet eine doppelte Halbjahresnummer weiterhin als Belegung', () =>
    withFach(async (provided) => {
      await provided(createHalbjahr(firstHalbjahr));
      await provided(createHalbjahr(secondHalbjahr));
      const second = (await provided(listHalbjahre)).find(
        (halbjahr) => halbjahr.half === 2,
      );
      if (second === undefined) {
        throw new Error('Das 2. Halbjahr fehlt.');
      }

      const created = await provided(
        Effect.flip(createHalbjahr({ ...firstHalbjahr, klassenstufe: 'J1' })),
      );
      const moved = await provided(
        Effect.flip(
          updateHalbjahr({
            ...secondHalbjahr,
            id: second.id,
            half: 1,
            klassenstufe: 'J1',
          }),
        ),
      );

      expect(created._tag).toBe('HalbjahrBelegungDoppelt');
      expect(moved._tag).toBe('HalbjahrBelegungDoppelt');
    }));
});

describe('Eine Klassenstufe je Schuljahr in der Datenbank', () => {
  it('lehnt gemischte Halbjahre eines Schuljahrs ab', () =>
    withPostgresTestDatabase(async (pool) => {
      await Effect.runPromise(migrateDatabase(pool));
      const first = {
        id: 'erstes',
        klassenstufe: '10',
        schoolYear: '2026/27',
        half: 1 as const,
        system: 'sechser' as const,
      };
      await insertTerm(pool, first);

      const mixedKlassenstufe = await rejection(
        insertTerm(pool, {
          ...first,
          id: 'kursstufe',
          half: 2,
          klassenstufe: 'J1',
          system: 'punkte',
        }),
      );
      const mixedSystem = await rejection(
        insertTerm(pool, { ...first, id: 'punkte', half: 2, system: 'punkte' }),
      );
      await insertTerm(pool, { ...first, id: 'zweites', half: 2 });
      const changedLater = await rejection(
        pool.query(
          `UPDATE term SET klassenstufe = 'J1', system = 'punkte' WHERE id = 'zweites'`,
        ),
      );
      await insertTerm(pool, {
        ...first,
        id: 'folgejahr',
        schoolYear: '2027/28',
        klassenstufe: 'J1',
        system: 'punkte',
      });

      expect(mixedKlassenstufe).toMatchObject({
        code: exclusionViolation,
        constraint: 'term_school_year_klassenstufe_shared',
      });
      expect(mixedSystem).toMatchObject({
        code: exclusionViolation,
        constraint: 'term_school_year_system_shared',
      });
      expect(changedLater.code).toBe(exclusionViolation);
      expect(await countRows(pool, 'term', '2026/27')).toBe(2);
    }));
});

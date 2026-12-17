import { and, asc, desc, eq, lt, min, ne } from 'drizzle-orm';
import { Effect } from 'effect';
import { PgDrizzle } from '#/shared/db/pg-drizzle.ts';

import {
  fachTable,
  halbjahrTable,
  schoolYearFachSetTable,
  schoolYearFachTable,
} from '#/shared/db/schema.ts';
import { decodeGewichtung } from './fach-gewichtung.ts';
import type { Fachgewichtung } from './notenwert.ts';

export type SchoolYearFach = {
  readonly id: string;
  readonly schoolYear: string;
  readonly name: string;
  readonly shortName: string;
  readonly gewichtung: Fachgewichtung;
  readonly sortOrder: number;
  readonly archived: boolean;
};

// Die Gewichtung wird nur beim Lesen eines Fachs dekodiert, damit jede
// Auswertung stromabwärts mit getypten Gewichten rechnet und total bleibt.
const fromFach = (fach: typeof fachTable.$inferSelect, schoolYear: string) =>
  decodeGewichtung(fach.weighting, fach.id).pipe(
    Effect.map(
      (gewichtung): SchoolYearFach => ({
        id: fach.id,
        schoolYear,
        name: fach.name,
        shortName: fach.shortName,
        gewichtung,
        sortOrder: fach.sortOrder,
        archived: fach.archived,
      }),
    ),
  );

const fromSchoolYear = (fach: typeof schoolYearFachTable.$inferSelect) =>
  decodeGewichtung(fach.weighting, fach.subjectId).pipe(
    Effect.map(
      (gewichtung): SchoolYearFach => ({
        id: fach.subjectId,
        schoolYear: fach.schoolYear,
        name: fach.name,
        shortName: fach.shortName,
        gewichtung,
        sortOrder: fach.sortOrder,
        archived: fach.archived,
      }),
    ),
  );

const toSchoolYearRow = (fach: SchoolYearFach) => ({
  schoolYear: fach.schoolYear,
  subjectId: fach.id,
  name: fach.name,
  shortName: fach.shortName,
  weighting: fach.gewichtung,
  sortOrder: fach.sortOrder,
  archived: fach.archived,
});

export const loadSchoolYearFachSnapshot = (schoolYear: string) =>
  Effect.gen(function* () {
    const db = yield* PgDrizzle;
    const faecher = yield* db
      .select()
      .from(schoolYearFachTable)
      .where(eq(schoolYearFachTable.schoolYear, schoolYear))
      .orderBy(
        asc(schoolYearFachTable.sortOrder),
        asc(schoolYearFachTable.name),
      );
    return yield* Effect.forEach(faecher, fromSchoolYear);
  });

const saveFachSnapshot = (
  schoolYear: string,
  faecher: ReadonlyArray<SchoolYearFach>,
) =>
  Effect.gen(function* () {
    const db = yield* PgDrizzle;
    if (faecher.length > 0) {
      yield* db
        .insert(schoolYearFachTable)
        .values(faecher.map(toSchoolYearRow))
        .onConflictDoNothing();
    }
    yield* db
      .insert(schoolYearFachSetTable)
      .values({ schoolYear })
      .onConflictDoNothing();
  });

/**
 * Fixiert ein neues Schuljahr aus dem zuletzt begonnenen früheren Schuljahr.
 * Ohne früheres Schuljahr übernimmt es jedes Fach so, wie es angelegt wurde.
 */
export const materializeNewSchoolYear = (schoolYear: string) =>
  Effect.gen(function* () {
    const db = yield* PgDrizzle;
    const marker = yield* db
      .select({ schoolYear: schoolYearFachSetTable.schoolYear })
      .from(schoolYearFachSetTable)
      .where(eq(schoolYearFachSetTable.schoolYear, schoolYear));
    if (marker.length > 0) {
      return;
    }
    const targetStart = yield* db
      .select({ startsOn: min(halbjahrTable.startsOn) })
      .from(halbjahrTable)
      .where(eq(halbjahrTable.schoolYear, schoolYear));
    const previousYear = db
      .select({ schoolYear: halbjahrTable.schoolYear })
      .from(halbjahrTable)
      .where(
        and(
          ne(halbjahrTable.schoolYear, schoolYear),
          lt(halbjahrTable.startsOn, targetStart[0]?.startsOn ?? ''),
        ),
      )
      .orderBy(desc(halbjahrTable.startsOn))
      .limit(1)
      .as('previous_year');
    // Ein SELECT sieht das Vorjahr und seine Fächer auch dann im selben
    // Stand, wenn parallel das letzte Halbjahr des Vorjahrs gelöscht wird.
    const source = yield* db
      .select({ fach: schoolYearFachTable })
      .from(previousYear)
      .leftJoin(
        schoolYearFachTable,
        eq(schoolYearFachTable.schoolYear, previousYear.schoolYear),
      );
    const faecher =
      source.length === 0
        ? yield* db
            .select()
            .from(fachTable)
            .orderBy(asc(fachTable.sortOrder), asc(fachTable.name))
            .pipe(
              Effect.flatMap((rows) =>
                Effect.forEach(rows, (fach) => fromFach(fach, schoolYear)),
              ),
            )
        : yield* Effect.forEach(
            source.flatMap(({ fach }) => (fach === null ? [] : [fach])),
            (fach) => fromSchoolYear({ ...fach, schoolYear }),
          );
    yield* saveFachSnapshot(schoolYear, faecher);
  });

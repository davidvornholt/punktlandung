import { and, eq, max } from 'drizzle-orm';
import { Effect } from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';
import { PgDrizzle } from '#/shared/db/pg-drizzle.ts';

import {
  fachTable,
  halbjahrTable,
  schoolYearFachTable,
} from '#/shared/db/schema.ts';
import type { Fachgewichtung } from '#/shared/noten/notenwert.ts';
import type { SchoolYearFach } from '#/shared/noten/school-year-fach-snapshot.ts';
import { loadSchoolYearFachSnapshot } from '#/shared/noten/school-year-fach-snapshot.ts';
import { FachNotFound, FachSchoolYearNotFound } from '../errors/fach-errors.ts';
import type { FachInput, FachUpdate } from '../schemas/fach-schema.ts';

export type Fach = {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly gewichtung: Fachgewichtung;
  readonly sortOrder: number;
};

const toFach = (row: SchoolYearFach): Fach => ({
  id: row.id,
  name: row.name,
  shortName: row.shortName,
  gewichtung: row.gewichtung,
  sortOrder: row.sortOrder,
});

const toColumns = (input: FachInput | FachUpdate) => ({
  name: input.name,
  shortName: input.shortName,
  weighting: input.gewichtung,
});

const prepareMutation = (schoolYear: string) =>
  Effect.gen(function* () {
    const db = yield* PgDrizzle;
    // Nach id geordnet wie die Sperre beim Ändern eines Halbjahrs, damit
    // sich beide nicht gegenseitig blockieren.
    const halbjahre = yield* db
      .select()
      .from(halbjahrTable)
      .orderBy(halbjahrTable.id)
      .for('update');
    if (!halbjahre.some((halbjahr) => halbjahr.schoolYear === schoolYear)) {
      return yield* Effect.fail(new FachSchoolYearNotFound({ schoolYear }));
    }
  });

export const listFaecher = (schoolYear: string) =>
  loadSchoolYearFachSnapshot(schoolYear).pipe(
    Effect.map((faecher) =>
      faecher.filter((fach) => !fach.archived).map(toFach),
    ),
  );

/**
 * Creates the Fach, or corrects it when its form was already saved and only
 * the answer was lost.
 */
export const createFach = (input: FachInput) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const db = yield* PgDrizzle;
        yield* prepareMutation(input.schoolYear);
        const highest = yield* db
          .select({ value: max(schoolYearFachTable.sortOrder) })
          .from(schoolYearFachTable)
          .where(eq(schoolYearFachTable.schoolYear, input.schoolYear));
        const sortOrder = (highest[0]?.value ?? -1) + 1;
        const columns = toColumns(input);
        yield* db
          .insert(fachTable)
          .values({ id: input.id, sortOrder, ...columns })
          .onConflictDoUpdate({ target: fachTable.id, set: columns });
        yield* db
          .insert(schoolYearFachTable)
          .values({
            schoolYear: input.schoolYear,
            subjectId: input.id,
            sortOrder,
            ...columns,
          })
          .onConflictDoUpdate({
            target: [
              schoolYearFachTable.schoolYear,
              schoolYearFachTable.subjectId,
            ],
            set: columns,
          });
      }),
    );
  });

export const updateFach = (input: FachUpdate) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const db = yield* PgDrizzle;
        yield* prepareMutation(input.schoolYear);
        const updated = yield* db
          .update(schoolYearFachTable)
          .set(toColumns(input))
          .where(
            and(
              eq(schoolYearFachTable.schoolYear, input.schoolYear),
              eq(schoolYearFachTable.subjectId, input.id),
            ),
          )
          .returning({ id: schoolYearFachTable.subjectId });
        if (updated.length === 0) {
          return yield* Effect.fail(
            new FachNotFound({
              fachId: input.id,
              schoolYear: input.schoolYear,
            }),
          );
        }
      }),
    );
  });

export const archiveFach = (id: string, schoolYear: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const db = yield* PgDrizzle;
        yield* prepareMutation(schoolYear);
        const archived = yield* db
          .update(schoolYearFachTable)
          .set({ archived: true })
          .where(
            and(
              eq(schoolYearFachTable.schoolYear, schoolYear),
              eq(schoolYearFachTable.subjectId, id),
            ),
          )
          .returning({ id: schoolYearFachTable.subjectId });
        if (archived.length === 0) {
          return yield* Effect.fail(
            new FachNotFound({ fachId: id, schoolYear }),
          );
        }
      }),
    );
  });

import { expect, it } from 'bun:test';
import { Schema } from 'effect';

import { NotenFields } from './note-schema.ts';

it('drops the invisible NUL character that Postgres refuses to store', () => {
  const pasted = {
    subjectId: 'mathematik',
    kind: 'klausur',
    wert: 12,
    gewicht: 1,
    datum: '2026-10-01',
    notiz: 'Analy\0sis',
  };
  expect(Schema.decodeUnknownSync(NotenFields)(pasted).notiz).toBe('Analysis');
});

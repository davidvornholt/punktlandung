import { Schema } from 'effect';

import { TypedText } from '#/shared/db/typed-text.ts';
import { FachgewichtungSchema } from '#/shared/noten/fach-gewichtung.ts';

/** Eingabegrenzen — auch die Formulare nutzen sie für ihre Attribute. */
export const fachLimits = {
  nameMax: 100,
  maxShortName: 10,
  maxIdLength: 64,
} as const;

export const FachFields = Schema.Struct({
  name: TypedText.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(fachLimits.nameMax),
  ),
  shortName: TypedText.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(fachLimits.maxShortName),
  ),
  gewichtung: FachgewichtungSchema,
});

export type FachFields = typeof FachFields.Type;

export const FachInput = Schema.Struct({
  /**
   * The form makes it once and sends it with every try to save, so a save
   * that is repeated because its answer was lost finds its Fach instead of
   * creating a second one.
   */
  id: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(fachLimits.maxIdLength),
  ),
  schoolYear: Schema.String,
  ...FachFields.fields,
});

export type FachInput = typeof FachInput.Type;

export const FachUpdate = Schema.Struct({
  ...FachInput.fields,
  id: Schema.String,
});

export type FachUpdate = typeof FachUpdate.Type;

export const FachId = Schema.Struct({
  id: Schema.String,
  schoolYear: Schema.String,
});

export type FachId = typeof FachId.Type;

export const FaecherQuery = Schema.Struct({
  schoolYear: Schema.String,
});

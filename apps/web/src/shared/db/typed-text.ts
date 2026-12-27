import { Schema, SchemaGetter } from 'effect';

/**
 * Text someone typed or pasted, as Postgres can store it. It refuses the NUL
 * character, which pasted text can hold unseen, and the refusal fails the save
 * however often it is sent again.
 */
export const TypedText = Schema.String.pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transform((text) => text.replaceAll('\0', '')),
    encode: SchemaGetter.passthrough(),
  }),
);

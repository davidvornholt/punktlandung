/**
 * Wählt die vorkomprimierte Fassung eines Assets, die der Browser laut
 * `Accept-Encoding` versteht. `scripts/compress-assets.ts` legt sie beim
 * Build neben die Datei: Brotli ist kleiner und kommt deshalb vor gzip.
 */

export type StaticEncoding = {
  readonly encoding: 'br' | 'gzip';
  readonly suffix: '.br' | '.gz';
};

const encodingsByPreference: ReadonlyArray<StaticEncoding> = [
  { encoding: 'br', suffix: '.br' },
  { encoding: 'gzip', suffix: '.gz' },
];

// `q=0` heißt: diese Kodierung nicht.
const refused = /^\s*q\s*=\s*0(?:\.0*)?\s*$/u;

const accepted = (header: string): ReadonlySet<string> =>
  new Set(
    header
      .split(',')
      .map((part) => part.trim().toLowerCase().split(';'))
      .filter(
        ([, ...parameters]) =>
          !parameters.some((parameter) => refused.test(parameter)),
      )
      .map(([name]) => name?.trim() ?? ''),
  );

export const acceptedEncodings = (
  header: string | null,
): ReadonlyArray<StaticEncoding> => {
  if (header === null) {
    return [];
  }
  const names = accepted(header);
  return encodingsByPreference.filter(({ encoding }) => names.has(encoding));
};

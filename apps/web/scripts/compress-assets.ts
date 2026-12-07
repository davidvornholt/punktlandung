/**
 * Legt beim Build Brotli- und gzip-Fassungen der Skripte und Stylesheets
 * neben die Dateien in dist/client/assets. Caddy reicht Antworten
 * unkomprimiert durch, also liefert `scripts/serve.ts` diese Fassungen aus.
 * Dateien unter 1 KB lohnen die Kompression nicht.
 */

import { readdir } from 'node:fs/promises';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const assetsDirUrl = new URL('../dist/client/assets/', import.meta.url);
const compressible = /\.(?:css|js|svg)$/u;
const minimumBytes = 1024;

const compress = async (name: string): Promise<void> => {
  const content = new Uint8Array(
    await Bun.file(new URL(name, assetsDirUrl)).arrayBuffer(),
  );
  if (content.byteLength < minimumBytes) {
    return;
  }
  await Promise.all([
    Bun.write(
      new URL(`${name}.br`, assetsDirUrl),
      brotliCompressSync(content, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
        },
      }),
    ),
    Bun.write(
      new URL(`${name}.gz`, assetsDirUrl),
      gzipSync(content, { level: 9 }),
    ),
  ]);
};

const names = await readdir(assetsDirUrl);
await Promise.all(
  names.filter((name) => compressible.test(name)).map(compress),
);

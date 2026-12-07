import { describe, expect, it } from 'bun:test';

import { acceptedEncodings } from './static-encoding.ts';

const encodings = (header: string | null) =>
  acceptedEncodings(header).map(({ encoding }) => encoding);

describe('acceptedEncodings', () => {
  it('prefers Brotli over gzip, whatever order the browser lists them in', () => {
    expect(encodings('gzip, deflate, br, zstd')).toEqual(['br', 'gzip']);
  });

  it('offers only gzip to a client without Brotli', () => {
    expect(encodings('gzip, deflate')).toEqual(['gzip']);
  });

  it('offers nothing without the header', () => {
    expect(encodings(null)).toEqual([]);
    expect(encodings('identity')).toEqual([]);
  });

  it('skips an encoding the client refuses with q=0', () => {
    expect(encodings('br;q=0, gzip;q=0.8')).toEqual(['gzip']);
  });
});

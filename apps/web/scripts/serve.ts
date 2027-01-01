/**
 * Produktionsserver: bedient die statischen Client-Assets aus dist/client
 * und reicht alles andere an den TanStack-Start-SSR-Handler weiter. Der von
 * `vite build` erzeugte Server-Entry (dist/server/server.js) exportiert nur
 * einen Fetch-Handler und liefert selbst keine statischen Dateien aus.
 */

import process from 'node:process';

import { parsePort } from './server-config.ts';
import { drainTimeoutMs, shutdown } from './server-shutdown.ts';
import { acceptedEncodings } from './static-encoding.ts';

type StartServerEntry = {
  readonly default: {
    readonly fetch: (request: Request) => Promise<Response> | Response;
  };
};

const serverEntryUrl = new URL('../dist/server/server.js', import.meta.url);
const clientDirUrl = new URL('../dist/client/', import.meta.url);
const port = parsePort(Bun.env.PORT);

// Der Container startet diesen Server über `bun run start`, das Podmans
// SIGTERM weiterreicht. Ohne Handler beendet das Signal diesen Prozess, und
// `bun run` stürzt als PID 1 beim Versuch ab, am selben Signal zu sterben:
// Exit 139, den die systemd-Unit des Slots als Fehlschlag wertet. Die Handler
// stehen deshalb vor dem Laden des SSR-Bundles und bleiben bestehen, damit
// weder ein Stopp beim Start noch ein zweites Signal das Abarbeiten abbricht.
// eslint-disable-next-line prefer-const -- `stop` can read it before it is set.
let server: Bun.Server<undefined> | undefined;
let stopping = false;
const stop = async () => {
  if (stopping) {
    return;
  }
  stopping = true;
  if (server) {
    await shutdown(server, drainTimeoutMs);
  }
  process.exit(0);
};
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());

const { default: startServer } = (await import(
  serverEntryUrl.href
)) as StartServerEntry;

const immutableCache = 'public, max-age=31536000, immutable';

// Für Assets gibt es vorkomprimierte Fassungen (scripts/compress-assets.ts).
// Die erste, die der Browser versteht und die existiert, geht raus.
const serveAsset = async (
  file: Bun.BunFile,
  pathname: string,
  acceptEncoding: string | null,
): Promise<Response> => {
  const headers = { 'cache-control': immutableCache, vary: 'Accept-Encoding' };
  const candidates = await Promise.all(
    acceptedEncodings(acceptEncoding).map(async (candidate) => {
      const compressed = Bun.file(
        new URL(`.${pathname}${candidate.suffix}`, clientDirUrl),
      );
      return { ...candidate, compressed, exists: await compressed.exists() };
    }),
  );
  const chosen = candidates.find(({ exists }) => exists);
  if (chosen) {
    return new Response(chosen.compressed, {
      headers: {
        ...headers,
        'content-encoding': chosen.encoding,
        'content-type': file.type,
      },
    });
  }
  return new Response(file, { headers });
};

const serveStatic = async (request: Request): Promise<Response | null> => {
  const { pathname } = new URL(request.url);
  // Kein Pfadausbruch aus dist/client; Assets haben schlichte Pfade.
  if (pathname.includes('..') || pathname === '/') {
    return null;
  }
  const file = Bun.file(new URL(`.${pathname}`, clientDirUrl));
  if (!(await file.exists())) {
    return null;
  }
  return pathname.startsWith('/assets/')
    ? serveAsset(file, pathname, request.headers.get('accept-encoding'))
    : new Response(file);
};

server = Bun.serve({
  port,
  hostname: '0.0.0.0',
  fetch: async (request) => {
    const staticValue = await serveStatic(request);
    return staticValue ?? startServer.fetch(request);
  },
});

await Bun.write(Bun.stdout, `Punktlandung läuft auf ${server.url}\n`);

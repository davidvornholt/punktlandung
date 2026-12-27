import { type Effect, ManagedRuntime } from 'effect';

import { DatabaseLive } from '#/shared/db/effect-client.ts';
import { throwExitFailure } from '#/shared/exit-failure.ts';

/**
 * Prozessweite Effect-Runtime. Serverfunktionen (Entrypoints) übersetzen
 * Effect-Programme mit `runServerEffect` in Promises; Features bleiben
 * Effect-basiert. Nicht exportiert: `runtime.runPromise` verpackt einen
 * fachlichen Fehler so, dass im Browser nur ein allgemeiner ankommt.
 */
const runtime = ManagedRuntime.make(DatabaseLive);

type RuntimeContext = ManagedRuntime.ManagedRuntime.Services<typeof runtime>;

/** Führt das Effect-Programm einer Serverfunktion aus. */
export const runServerEffect = <A, E>(
  effect: Effect.Effect<A, E, RuntimeContext>,
): Promise<A> => runtime.runPromiseExit(effect).then(throwExitFailure);

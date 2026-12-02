import type { HealthResponse } from './schemas.js';
import { type Handler, json } from './types.js';
import { stateOf, utcIso } from './views.js';

const HOUR_MS = 60 * 60 * 1000;

/**
 * GET /health, for the Docker healthcheck: healthy while some location
 * succeeded within max_stale_hours, or there is nothing to refresh.
 */
export const getHealth: Handler = (_request, deps) => {
  const now = deps.clock();
  const snapshot = deps.watcher.snapshot();
  const successes = snapshot.locations.flatMap((entry) =>
    entry.lastSuccessAt === null ? [] : [entry.lastSuccessAt],
  );
  const last = successes.length === 0 ? undefined : Math.max(...successes);
  const anyActive = deps.store
    .locations()
    .some((location) => stateOf(location, snapshot, now, deps.homeTimezone) === 'active');
  const ok =
    !anyActive || (last !== undefined && now.getTime() - last <= deps.maxStaleHours * HOUR_MS);
  const body: HealthResponse = { ok, lastRefreshAt: last === undefined ? null : utcIso(last) };
  return json(ok ? 200 : 503, body);
};

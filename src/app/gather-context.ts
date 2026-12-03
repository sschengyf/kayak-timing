import { logger } from '#/infra/index.js';
import type { Fetch } from '#/sources/index.js';
import type { GatherContext } from '#/watcher/index.js';
import type { Setup } from './setup.js';

/** What gather needs, from the loaded setup; shared by the service and the dry runs. */
export function gatherContext(setup: Setup, fetchFn: Fetch): GatherContext {
  return {
    fetch: fetchFn,
    log: logger,
    dataDir: setup.paths.dataDir,
    niwaApiKey: setup.secrets.niwaApiKey,
    homeTimezone: setup.config.user.homeTimezone,
    forecastDays: setup.config.service.forecastDays,
    holidayRegion: setup.store.settings().holidayRegion,
  };
}

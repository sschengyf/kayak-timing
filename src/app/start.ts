import { logger } from '#/infra/index.js';
import { locationState } from '#/locations/index.js';
import { loadSetup } from './setup.js';
import { describeLocation, describeSettings } from './summary.js';

// The watcher (stage 5a) and the HTTP API (stage 5b) plug in here.
const IDLE_TICK_MS = 60_000;

export async function start(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<void> {
  const { paths, config, settings, locations } = await loadSetup(env, cwd);

  const now = new Date();
  logger.info(`Config loaded from ${paths.config}; data in ${paths.dataDir}`);
  logger.info(`Settings: ${describeSettings(settings)}`);
  logger.info(`${locations.length} location(s):`);
  for (const location of locations) {
    const state = locationState(location, now, config.user.homeTimezone);
    logger.info(`  ${describeLocation(location, state)}`);
  }

  // Keeps the event loop alive until a signal arrives; the watcher's
  // once-a-minute check takes over this role in stage 5a.
  const idle = setInterval(() => undefined, IDLE_TICK_MS);
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info(`Received ${signal}, shutting down`);
    clearInterval(idle);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  logger.info('kayak started (stage 2: config and locations loaded; no data or API yet)');
}

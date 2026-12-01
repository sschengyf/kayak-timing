import { hostname } from 'node:os';
import { join } from 'node:path';
import { acquireLock, isProcessAlive, logger } from '#/infra/index.js';
import { locationState } from '#/locations/index.js';
import { createWatcher, gather, readSnapshot, writeSnapshot } from '#/watcher/index.js';
import { gatherContext } from './gather-context.js';
import { loadSetup, unwrap } from './setup.js';
import { createShutdown } from './shutdown.js';
import { describeLocation, describeSettings } from './summary.js';

// How long SIGTERM waits for a refresh in progress; compose.yaml's stop_grace_period is longer.
const SHUTDOWN_WAIT_MS = 10_000;

export async function start(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<void> {
  const setup = await loadSetup(env, cwd);
  const { paths, config, settings, locations } = setup;
  const lock = unwrap(
    await acquireLock(join(paths.dataDir, 'app.lock'), {
      pid: process.pid,
      hostname: hostname(),
      now: new Date(),
      isAlive: isProcessAlive,
    }),
  );

  const initial = await readSnapshot(paths.dataDir, logger);

  const now = new Date();
  logger.info(`Config loaded from ${paths.config}; data in ${paths.dataDir}`);
  logger.info(`Settings: ${describeSettings(settings)}`);
  logger.info(`${locations.length} location(s):`);
  for (const location of locations) {
    const state = locationState(location, now, config.user.homeTimezone);
    logger.info(`  ${describeLocation(location, state)}`);
  }

  const context = gatherContext(setup, fetch);
  const watcher = createWatcher({
    initial,
    gather: (picked, options) => gather(context, picked, options),
    saveSnapshot: (snapshot) => writeSnapshot(paths.dataDir, snapshot, logger),
    locations: () => locations,
    settings: () => settings,
    homeTimezone: config.user.homeTimezone,
    forecastDays: config.service.forecastDays,
    refreshMinutes: config.service.refreshMinutes,
    log: logger,
    clock: () => new Date(),
    every: (tick, ms) => {
      const timer = setInterval(tick, ms);
      return () => clearInterval(timer);
    },
  });

  const shutdown = createShutdown({
    stop: (ms) => watcher.stop(ms),
    lock,
    log: logger,
    exit: (code) => process.exit(code),
    waitMs: SHUTDOWN_WAIT_MS,
  });
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  void watcher.start();
  logger.info(
    `kayak started (stage 5a: refreshing every ${config.service.refreshMinutes} minutes; no API yet)`,
  );
}

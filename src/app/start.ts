import { hostname } from 'node:os';
import { join } from 'node:path';
import { createApiServer } from '#/api/index.js';
import { acquireLock, isProcessAlive, logger } from '#/infra/index.js';
import { locationState } from '#/locations/index.js';
import { forgetLocation } from '#/sources/index.js';
import { createWatcher, gather, readSnapshot, writeSnapshot } from '#/watcher/index.js';
import { gatherContext } from './gather-context.js';
import { loadSetup, StartupError, unwrap } from './setup.js';
import { createShutdown } from './shutdown.js';
import { describeLocation, describeSettings } from './summary.js';

// How long SIGTERM waits for a refresh in progress; compose.yaml's stop_grace_period is longer.
const SHUTDOWN_WAIT_MS = 10_000;

export async function start(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<void> {
  const setup = await loadSetup(env, cwd);
  const { paths, config, store } = setup;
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
  logger.info(`Settings: ${describeSettings(store.settings())}`);
  logger.info(`${store.locations().length} location(s):`);
  for (const location of store.locations()) {
    const state = locationState(location, now, config.user.homeTimezone);
    logger.info(`  ${describeLocation(location, state)}`);
  }

  const context = gatherContext(setup, fetch);
  const watcher = createWatcher({
    initial,
    gather: (picked, options) => gather(context, picked, options),
    saveSnapshot: (snapshot) => writeSnapshot(paths.dataDir, snapshot, logger),
    locations: () => store.locations(),
    settings: () => store.settings(),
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

  const server = createApiServer({
    store,
    watcher,
    forgetLocation: (id) => forgetLocation({ dataDir: paths.dataDir, log: logger }, id),
    homeTimezone: config.user.homeTimezone,
    forecastDays: config.service.forecastDays,
    maxStaleHours: config.service.maxStaleHours,
    clock: () => new Date(),
    log: logger,
    token: setup.secrets.apiToken,
  });
  const host = env.KAYAK_HOST || '127.0.0.1';
  const listening = await server.listen(config.service.port, host);
  if (!listening.ok) {
    await lock.release();
    throw new StartupError(listening.reason);
  }

  const shutdown = createShutdown({
    closeServer: () => server.close(),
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
    `kayak listening on http://${host}:${listening.data.port}; refreshing every ${config.service.refreshMinutes} minutes`,
  );
}

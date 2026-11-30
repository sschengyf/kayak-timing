import { ensureDataDir, loadSecrets, logger, registerSecrets, type Result } from '#/infra/index.js';
import { locationState, mergeLocations, readLocationsFile } from '#/locations/index.js';
import { effectiveSettings, readSettingsFile } from '#/settings/index.js';
import { loadConfig } from './config.js';
import { resolvePaths } from './paths.js';
import { describeLocation, describeSettings } from './summary.js';

/** A startup problem the user can fix; logged without a stack trace. */
export class StartupError extends Error {
  override name = 'StartupError';
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new StartupError(result.reason);
  return result.data;
}

// The watcher (stage 5a) and the HTTP API (stage 5b) plug in here.
const IDLE_TICK_MS = 60_000;

export async function start(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<void> {
  const paths = resolvePaths(env, cwd);
  const configResult = await loadConfig(paths.config);
  const secretsResult = loadSecrets(env);
  // Report config and secret problems together, so one round of fixes is enough.
  const problems = [configResult, secretsResult].flatMap((result) =>
    result.ok ? [] : [result.reason],
  );
  if (problems.length > 0) throw new StartupError(problems.join('\n'));
  const config = unwrap(configResult);
  const secrets = unwrap(secretsResult);
  registerSecrets([secrets.niwaApiKey, secrets.apiToken]);
  unwrap(await ensureDataDir(paths.dataDir));

  const settings = effectiveSettings(
    config.restDays,
    config.availability,
    unwrap(await readSettingsFile(paths.dataDir)),
  );
  const locations = unwrap(
    mergeLocations(
      config.locations,
      unwrap(await readLocationsFile(paths.dataDir)),
      config.defaults,
    ),
  );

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

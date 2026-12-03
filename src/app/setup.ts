import { createStore, type Store } from '#/api/index.js';
import {
  ensureDataDir,
  loadSecrets,
  registerSecrets,
  type Result,
  type Secrets,
} from '#/infra/index.js';
import { readLocationsFile } from '#/locations/index.js';
import { readSettingsFile } from '#/settings/index.js';
import { type Config, loadConfig } from './config.js';
import { type Paths, resolvePaths } from './paths.js';

/** A startup problem the user can fix; logged without a stack trace. */
export class StartupError extends Error {
  override name = 'StartupError';
}

export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new StartupError(result.reason);
  return result.data;
}

export interface Setup {
  paths: Paths;
  config: Config;
  secrets: Secrets;
  /** The locations and settings in effect: config.toml with the runtime changes in data/. */
  store: Store;
}

/** Everything the service and the dry-run commands read before they do anything. */
export async function loadSetup(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<Setup> {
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

  const store = unwrap(
    createStore({
      dataDir: paths.dataDir,
      configLocations: config.locations,
      defaults: config.defaults,
      restDays: config.restDays,
      availability: config.availability,
      settingsFile: unwrap(await readSettingsFile(paths.dataDir)),
      locationsFile: unwrap(await readLocationsFile(paths.dataDir)),
    }),
  );
  return { paths, config, secrets, store };
}

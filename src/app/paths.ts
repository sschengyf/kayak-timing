import { resolve } from 'node:path';

export interface Paths {
  config: string;
  dataDir: string;
}

/** Both default to the working directory (/app in Docker). */
export function resolvePaths(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Paths {
  return {
    config: resolve(cwd, env.KAYAK_CONFIG || 'config.toml'),
    dataDir: resolve(cwd, env.KAYAK_DATA_DIR || 'data'),
  };
}

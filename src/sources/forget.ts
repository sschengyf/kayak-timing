import { unlink } from 'node:fs/promises';
import { isNotFound, type Logger } from '#/infra/index.js';
import { tideCachePath } from './tides/get-tides.js';
import { readTimezones, writeTimezones } from './timezones/timezones.js';
import { weatherCachePath } from './weather/get-weather.js';

/**
 * Removes everything cached for a deleted location: its tides, weather and
 * timezone entry. Never throws; a file that cannot be removed is only logged.
 */
export async function forgetLocation(
  deps: { dataDir: string; log: Pick<Logger, 'warn'> },
  id: string,
): Promise<void> {
  for (const path of [tideCachePath(deps.dataDir, id), weatherCachePath(deps.dataDir, id)]) {
    await unlink(path).catch((error: unknown) => {
      if (!isNotFound(error)) {
        const code = (error as NodeJS.ErrnoException).code ?? String(error);
        deps.log.warn(`${path} cannot be removed (${code})`);
      }
    });
  }
  const timezones = await readTimezones(deps);
  if (!(id in timezones.locations)) return;
  const { [id]: _removed, ...rest } = timezones.locations;
  await writeTimezones(deps, { ...timezones, locations: rest });
}

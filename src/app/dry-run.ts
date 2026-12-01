import type { Location } from '#/locations/index.js';
import { StartupError } from './setup.js';

/** Where the dry-run commands write their output. */
export type Print = (line: string) => void;

/** All locations, or the ones named; an unknown id is an error listing the known ones. */
export function pickLocations(locations: readonly Location[], ids: readonly string[]): Location[] {
  if (ids.length === 0) return [...locations];
  const unknown = ids.filter((id) => !locations.some((location) => location.id === id));
  if (unknown.length > 0) {
    const known = locations.map((location) => location.id).join(', ');
    throw new StartupError(`Unknown location id: ${unknown.join(', ')}. Known: ${known}`);
  }
  return locations.filter((location) => ids.includes(location.id));
}

import { fail, ok, type Result } from '#/infra/index.js';
import type { Location } from '#/locations/index.js';
import { isInNiwaCoverage } from './niwa.js';
import type { TideSource } from './types.js';

export interface TideSources {
  niwa: TideSource;
}

/** The location's tide_source if set, otherwise the provider that covers its coordinates. */
export function selectTideSource(
  location: Pick<Location, 'latitude' | 'longitude' | 'tideSource'>,
  sources: TideSources,
): Result<TideSource> {
  if (location.tideSource !== undefined) return ok(sources[location.tideSource]);
  if (isInNiwaCoverage(location.latitude, location.longitude)) return ok(sources.niwa);
  return fail('tides not supported at this location yet');
}

import { fail, ok, type Result } from '#/infra/index.js';
import type { Location } from '#/locations/index.js';
import { isInNiwaCoverage } from './niwa.js';
import type { TideSource } from './types.js';

export interface TideSources {
  niwa: TideSource;
}

type TideLocation = Pick<Location, 'latitude' | 'longitude' | 'tideSource'>;

/** The location's tide_source if set, otherwise the provider that covers its coordinates. */
export function tideSourceName(location: TideLocation): keyof TideSources | undefined {
  if (location.tideSource !== undefined) return location.tideSource;
  return isInNiwaCoverage(location.latitude, location.longitude) ? 'niwa' : undefined;
}

export function selectTideSource(location: TideLocation, sources: TideSources): Result<TideSource> {
  const name = tideSourceName(location);
  return name === undefined ? fail('tides not supported at this location yet') : ok(sources[name]);
}

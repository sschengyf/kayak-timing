import { DateTime } from 'luxon';
import type { Location } from './merge.js';

export type LocationState = 'active' | 'paused' | 'expired';

/**
 * A location expires once its `expires` date is over in the location's own
 * timezone, or in the user's home timezone while the location's is not known.
 */
export function locationState(
  location: Pick<Location, 'paused' | 'expires' | 'timezone'>,
  now: Date,
  homeTimezone: string,
): LocationState {
  if (location.expires !== undefined) {
    const zone = location.timezone ?? homeTimezone;
    const today = DateTime.fromJSDate(now, { zone }).toISODate();
    // ISO dates compare correctly as strings.
    if (today !== null && today > location.expires) return 'expired';
  }
  return location.paused ? 'paused' : 'active';
}

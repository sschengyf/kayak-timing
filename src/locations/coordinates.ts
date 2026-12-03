import type { Location } from './merge.js';

type Coordinates = Pick<Location, 'latitude' | 'longitude'>;

/** Whether data saved for one place (a cache, a recorded timezone) belongs to another. */
export const sameCoordinates = (a: Coordinates, b: Coordinates): boolean =>
  a.latitude === b.latitude && a.longitude === b.longitude;

import { DateTime } from 'luxon';

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;

/** HH:mm on the clock in the given zone. */
export const localClock = (millis: number, zone: string) =>
  DateTime.fromMillis(millis, { zone }).toFormat('HH:mm');

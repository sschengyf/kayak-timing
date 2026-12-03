import { DateTime, IANAZone } from 'luxon';
import { z } from 'zod';

/**
 * Exactly as written in the IANA database. Intl also accepts "pacific/auckland",
 * "+13:00" or "EST"; those would later mismatch the name Open-Meteo returns, or
 * ignore daylight saving.
 */
function isIanaName(name: string): boolean {
  if (!IANAZone.isValidZone(name)) return false;
  if (name !== 'UTC' && !name.includes('/')) return false;
  return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone === name;
}

/** An IANA timezone name such as Pacific/Auckland. */
export const TimezoneSchema = z.string().refine(isIanaName, {
  error: 'not an IANA timezone name, e.g. "Pacific/Auckland" (exact spelling, no offsets)',
});

/** A calendar date written as YYYY-MM-DD. */
export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'expected a date like 2026-12-24' })
  .refine((text) => DateTime.fromISO(text, { zone: 'UTC' }).isValid, { error: 'not a real date' });

export const UserSchema = z.strictObject({
  homeTimezone: TimezoneSchema,
});

export const ServiceSchema = z
  .strictObject({
    port: z.number().int().min(1).max(65535).default(8787),
    refreshMinutes: z.number().int().min(5).max(1440).default(60),
    // Tides are cached for 7 days, so the forecast cannot reach further.
    forecastDays: z.number().int().min(1).max(7).default(3),
    maxStaleHours: z.number().int().min(1).max(48).default(6),
  })
  .refine((service) => service.maxStaleHours * 60 > service.refreshMinutes, {
    error:
      'max_stale_hours must be longer than refresh_minutes, or every location turns stale between refreshes',
    path: ['maxStaleHours'],
  });

export type UserConfig = z.output<typeof UserSchema>;
export type ServiceConfig = z.output<typeof ServiceSchema>;

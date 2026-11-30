import { z } from 'zod';
import type { Result } from '#/infra/index.js';

export const TideExtremeSchema = z.strictObject({
  /** UTC milliseconds, to the minute. */
  time: z.number(),
  heightM: z.number(),
  type: z.enum(['high', 'low']),
});

export type TideExtreme = z.output<typeof TideExtremeSchema>;

export interface TideRequest {
  latitude: number;
  longitude: number;
  /** The first day, YYYY-MM-DD in the source's dayZone. */
  startDate: string;
  days: number;
}

/** One provider of tide predictions; overseas providers (batch 3) add another implementation. */
export interface TideSource {
  name: 'niwa';
  /** The height reference every returned height is relative to, e.g. LAT. */
  datum: string;
  /** The timezone the provider reads startDate in. */
  dayZone: string;
  fetchTides(request: TideRequest): Promise<Result<TideExtreme[]>>;
}

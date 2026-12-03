import { z } from 'zod';
import { fail, ok, type Result } from '#/infra/index.js';
import { type Fetch, getJson, type HttpResult } from '../http.js';
import type { TideExtreme, TideSource } from './types.js';

const URL_BASE = 'https://api.niwa.co.nz/tides/data';
// Lowest astronomical tide, the default and close to the chart datum LINZ tide tables use.
const DATUM = 'LAT';

/** What NIWA accepts; outside it answers 422 (confirmed in stage 3). */
export function isInNiwaCoverage(latitude: number, longitude: number): boolean {
  const longitudeOk =
    (longitude >= 160 && longitude <= 180) || (longitude >= -180 && longitude <= -175);
  return latitude >= -53 && latitude <= -29 && longitudeOk;
}

// Without an interval NIWA returns only the highs and lows, in time order.
const NiwaResponseSchema = z.object({
  metadata: z.object({ datum: z.string() }),
  values: z.array(z.object({ time: z.iso.datetime(), value: z.number() })),
});

const ValidationErrorSchema = z.object({ detail: z.array(z.object({ msg: z.string() })) });

/** Highs and lows alternate, so each point is a high when it is above its neighbour. */
export function parseNiwa(body: unknown): Result<TideExtreme[]> {
  const parsed = NiwaResponseSchema.safeParse(body);
  if (!parsed.success) return fail('NIWA: unexpected response format');
  if (parsed.data.metadata.datum !== DATUM) {
    return fail(`NIWA: expected heights relative to ${DATUM}, got ${parsed.data.metadata.datum}`);
  }
  const values = parsed.data.values;
  if (values.length < 2) return fail('NIWA: fewer than two highs and lows in the response');
  return ok(
    values.map((point, index) => {
      const neighbour = values[index + 1] ?? values[index - 1];
      return {
        time: Date.parse(point.time),
        heightM: point.value,
        type: neighbour !== undefined && point.value > neighbour.value ? 'high' : 'low',
      };
    }),
  );
}

function describeFailure(result: Extract<HttpResult, { ok: false }>): string {
  if (result.status === 401 || result.status === 403) {
    return `NIWA rejected the API key (HTTP ${result.status}); check NIWA_API_KEY in .env`;
  }
  if (result.status === 429) return 'NIWA: request quota used up (HTTP 429); will retry later';
  if (result.status === 422 && result.body !== undefined) {
    try {
      const details = ValidationErrorSchema.parse(JSON.parse(result.body));
      return `NIWA refused the request: ${details.detail.map((item) => item.msg).join('; ')}`;
    } catch {
      // Fall through to the generic message.
    }
  }
  return `NIWA: ${result.reason}`;
}

export function createNiwaSource(fetchFn: Fetch, apiKey: string): TideSource {
  return {
    name: 'niwa',
    datum: DATUM,
    // Confirmed in stage 3: startDate 2026-12-01 starts at 2026-11-30T11:00Z.
    dayZone: 'Pacific/Auckland',
    async fetchTides(request) {
      const query = new URLSearchParams({
        lat: String(request.latitude),
        long: String(request.longitude),
        startDate: request.startDate,
        numberOfDays: String(request.days),
        datum: DATUM,
      });
      // The key goes in a header, never the URL, so it cannot end up in a logged URL.
      const result = await getJson(fetchFn, `${URL_BASE}?${query}`, {
        headers: { 'x-apikey': apiKey },
      });
      return result.ok ? parseNiwa(result.data) : fail(describeFailure(result));
    },
  };
}

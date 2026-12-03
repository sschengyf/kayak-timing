import { z } from 'zod';
import { fail, IsoDateSchema, ok, type Result } from '#/infra/index.js';
import { type Fetch, getJson } from '../http.js';

const URL_BASE = 'https://date.nager.at/api/v3/PublicHolidays';

export const NationalHolidaySchema = z.strictObject({
  date: IsoDateSchema,
  name: z.string(),
  /** Regions it applies to (e.g. NZ-AUK); null for the whole country. */
  regions: z.array(z.string()).nullable(),
});

export type NationalHoliday = z.output<typeof NationalHolidaySchema>;

const NagerSchema = z.array(
  z.object({
    date: z.iso.date(),
    name: z.string(),
    counties: z.array(z.string()).nullable(),
    types: z.array(z.string()),
  }),
);

/** Public holidays only; Nager.Date also lists bank and school holidays for some countries. */
export function parseNager(body: unknown): Result<NationalHoliday[]> {
  const parsed = NagerSchema.safeParse(body);
  if (!parsed.success) return fail('Nager.Date: unexpected response format');
  return ok(
    parsed.data
      .filter((holiday) => holiday.types.includes('Public'))
      .map((holiday) => ({ date: holiday.date, name: holiday.name, regions: holiday.counties })),
  );
}

export async function fetchNationalHolidays(
  fetchFn: Fetch,
  year: number,
  country: string,
): Promise<Result<NationalHoliday[]>> {
  const result = await getJson(fetchFn, `${URL_BASE}/${year}/${country}`);
  return result.ok ? parseNager(result.data) : fail(`Nager.Date: ${result.reason}`);
}

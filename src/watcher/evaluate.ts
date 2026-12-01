import { fail, ok, type Result } from '#/infra/index.js';
import type { Location } from '#/locations/index.js';
import type { Holiday, Settings } from '#/settings/index.js';
import type { TideExtreme, Weather } from '#/sources/index.js';
import { computeWindows, type WindowResult } from '#/windows/index.js';
import type { LocationData } from './gather.js';

/** Everything a location needs to be calculated, all fetched successfully. */
export interface LocationInputs {
  timezone: string;
  weather: Weather;
  tides: TideExtreme[];
}

/** The inputs, or every reason they are not usable, e.g. "weather: ...; tides: ...". */
export function usableInputs(data: LocationData): Result<LocationInputs> {
  const { timezone, weather, tides } = data;
  if (timezone !== undefined && weather.ok && tides.ok) {
    return ok({ timezone: timezone.timezone, weather: weather.data, tides: tides.data });
  }
  return fail(
    [
      ...(weather.ok ? [] : [`weather: ${weather.reason}`]),
      ...(tides.ok ? [] : [`tides: ${tides.reason}`]),
      ...(timezone === undefined ? ['timezone unknown'] : []),
    ].join('; '),
  );
}

export interface EvaluateOptions {
  holidays: readonly Holiday[] | undefined;
  settings: Settings;
  now: Date;
  forecastDays: number;
}

export function evaluate(
  location: Location,
  inputs: LocationInputs,
  options: EvaluateOptions,
): WindowResult {
  return computeWindows({
    location,
    timezone: inputs.timezone,
    tides: inputs.tides,
    weather: inputs.weather,
    ...options,
  });
}

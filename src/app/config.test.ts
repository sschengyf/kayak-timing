import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeTempDir } from '../../test/helpers.js';
import { loadConfig } from './config.js';

const EXAMPLE = resolve(import.meta.dirname, '../../config.example.toml');

async function configFrom(toml: string) {
  const path = join(await makeTempDir(), 'config.toml');
  await writeFile(path, toml);
  return loadConfig(path);
}

describe('loadConfig', () => {
  it('accepts config.example.toml as shipped', async () => {
    const result = await loadConfig(EXAMPLE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.data.user.homeTimezone).toBe('Pacific/Auckland');
    expect(result.data.restDays).toEqual({
      restDaysOnly: true,
      holidayRegion: 'NZ-AUK',
      extraRestDays: [],
    });
    expect(result.data.locations.map((location) => location.id)).toEqual([
      'devonport-navy-base',
      'greenhithe-wharf',
      'browns-bay',
      'hahei-beach',
    ]);
  });

  it('needs only [user]; everything else has defaults', async () => {
    const result = await configFrom('[user]\nhome_timezone = "Pacific/Auckland"\n');
    if (!result.ok) throw new Error(result.reason);
    expect(result.data.service.port).toBe(8787);
    expect(result.data.defaults.maxWindKmh).toBe(15);
    expect(result.data.restDays).toEqual({
      restDaysOnly: true,
      holidayRegion: 'NZ-AUK',
      extraRestDays: [],
    });
    expect(result.data.availability).toBeUndefined();
    expect(result.data.locations).toEqual([]);
  });

  it('reports every problem at once, with the snake_case paths of the file', async () => {
    const result = await configFrom(`
[user]
home_timezone = "Auckland"

[defaults]
max_wnd_kmh = 12
min_tide_m = 2

[availability]
workday = ["17:00-9:00"]

[[locations]]
id = "browns-bay"
name = "Browns Bay"
latitude = -36.716
longitude = "174.75"
`);
    expect(result.ok).toBe(false);
    const reason = !result.ok ? result.reason : '';
    expect(reason).toContain('has errors:');
    expect(reason).toContain('user.home_timezone: not an IANA timezone name');
    expect(reason).toContain('defaults: unknown key "max_wnd_kmh"');
    expect(reason).toContain(
      'defaults.min_tide_m: min_tide_m can only be set on a single location',
    );
    expect(reason).toContain('availability.workday[0]: "17:00-9:00" is not a time range');
    expect(reason).toContain('locations[0].longitude: Invalid input: expected number');
  });

  it('asks for [user] home_timezone instead of guessing it', async () => {
    const result = await configFrom('[service]\nport = 8787\n');
    expect(!result.ok && result.reason).toContain('user:');
  });
});

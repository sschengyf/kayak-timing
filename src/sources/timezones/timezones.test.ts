import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeTempDir, recordingLogger } from '../../../test/helpers.js';
import {
  readTimezones,
  recordTimezone,
  resolveTimezone,
  type TimezonesFile,
  writeTimezones,
} from './timezones.js';

const EMPTY: TimezonesFile = { version: 1, locations: {} };
const hahei = { id: 'hahei-beach', latitude: -36.837, longitude: 175.807, timezone: undefined };

describe('recordTimezone and resolveTimezone', () => {
  it('uses the timezone from the coordinates until they change', () => {
    expect(resolveTimezone(hahei, EMPTY)).toBeUndefined();
    const { file, warning } = recordTimezone(EMPTY, hahei, 'Pacific/Auckland');
    expect(warning).toBeUndefined();
    expect(resolveTimezone(hahei, file)).toEqual({
      timezone: 'Pacific/Auckland',
      source: 'coordinates',
    });
    expect(resolveTimezone({ ...hahei, latitude: -36.9 }, file)).toBeUndefined();
  });

  it('prefers the configured timezone', () => {
    const configured = { ...hahei, timezone: 'Pacific/Chatham' };
    expect(resolveTimezone(configured, EMPTY)).toEqual({
      timezone: 'Pacific/Chatham',
      source: 'config',
    });
  });

  it('warns about a disagreeing configured timezone once, and again when either side changes', () => {
    const configured = { ...hahei, timezone: 'Australia/Sydney' };
    const first = recordTimezone(EMPTY, configured, 'Pacific/Auckland');
    expect(first.warning).toBe(
      'hahei-beach: timezone is set to Australia/Sydney, but its coordinates are in Pacific/Auckland; check the coordinates (latitude and longitude swapped?)',
    );
    const again = recordTimezone(first.file, configured, 'Pacific/Auckland');
    expect(again.warning).toBeUndefined();
    const edited = recordTimezone(
      again.file,
      { ...configured, timezone: 'Asia/Tokyo' },
      'Pacific/Auckland',
    );
    expect(edited.warning).toContain('set to Asia/Tokyo');
    const fixed = recordTimezone(
      edited.file,
      { ...configured, timezone: 'Pacific/Auckland' },
      'Pacific/Auckland',
    );
    expect(fixed.warning).toBeUndefined();
  });

  it('does not change the file it is given', () => {
    recordTimezone(EMPTY, hahei, 'Pacific/Auckland');
    expect(EMPTY).toEqual({ version: 1, locations: {} });
  });
});

describe('timezones.json', () => {
  it('round-trips and starts empty when missing or corrupt', async () => {
    const dataDir = await makeTempDir();
    const deps = { dataDir, log: recordingLogger() };
    expect(await readTimezones(deps)).toEqual(EMPTY);
    const { file } = recordTimezone(EMPTY, hahei, 'Pacific/Auckland');
    await writeTimezones(deps, file);
    expect(await readTimezones(deps)).toEqual(file);
    await writeFile(join(dataDir, 'timezones.json'), 'nope');
    expect(await readTimezones(deps)).toEqual(EMPTY);
    expect(deps.log.lines[0]).toContain('is corrupt');
  });
});

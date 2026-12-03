import { describe, expect, it } from 'vitest';
import { recordingLogger } from '../../test/helpers.js';
import { AUCKLAND, at, baseInput, high } from '../../test/windows-data.js';
import { fail, ok } from '#/infra/index.js';
import type { Location } from '#/locations/index.js';
import type { Settings } from '#/settings/index.js';
import type { Gathered, LocationData } from './gather.js';
import { EMPTY_SNAPSHOT, type Snapshot } from './snapshot.js';
import { createWatcher, type WatcherOptions, WatcherStoppedError } from './watcher.js';

const MINUTE = 60_000;
// Friday 4 December 2026, 08:00 in Auckland.
const START = at('2026-12-04T08:00');
const FRIDAY_TIDE = high('2026-12-04T10:30');
const SATURDAY_TIDE = high('2026-12-05T10:14', 3.1);

function location(id: string, extra: Partial<Location> = {}): Location {
  return {
    ...baseInput().location,
    id,
    name: id,
    latitude: -36.7,
    longitude: 174.75,
    timezone: undefined,
    tideSource: undefined,
    overrides: [],
    source: 'config',
    expires: undefined,
    paused: false,
    ...extra,
  };
}

const { weather } = baseInput();

function goodData(loc: Location): LocationData {
  return {
    location: loc,
    timezone: { timezone: AUCKLAND, source: 'coordinates' },
    weather: ok({
      ...weather,
      hourly: [...weather.hourly],
      daily: [...weather.daily],
      timezone: AUCKLAND,
      fetchedAt: START,
      latitude: loc.latitude,
      longitude: loc.longitude,
      days: 4,
    }),
    tides: ok([FRIDAY_TIDE, SATURDAY_TIDE]),
  };
}

const failedData = (loc: Location, reason = 'Open-Meteo: HTTP 503'): LocationData => ({
  ...goodData(loc),
  weather: fail(reason),
});

/**
 * A watcher with a clock the test moves, a fake gather whose answer per
 * location the test sets, and the minute timer left to the test (tick()).
 */
function setup(options: Partial<WatcherOptions> = {}) {
  const clock = { now: START };
  const failing = new Set<string>();
  const calls: { ids: string[]; refreshMinutes: number }[] = [];
  const saved: Snapshot[] = [];
  let settings: Settings = {
    ...baseInput().settings,
    restDaysOnlySource: 'config',
    holidayRegion: 'NZ-AUK',
  };
  const log = recordingLogger();
  let holidays: Gathered['holidays'] = ok([]);
  const locations = [location('browns-bay'), location('devonport')];
  const watcher = createWatcher({
    initial: EMPTY_SNAPSHOT,
    gather: async (picked, gatherOptions) => {
      calls.push({
        ids: picked.map((loc) => loc.id),
        refreshMinutes: gatherOptions.refreshMinutes,
      });
      return {
        locations: picked.map((loc) => (failing.has(loc.id) ? failedData(loc) : goodData(loc))),
        holidays,
      };
    },
    saveSnapshot: async (snapshot) => {
      saved.push(snapshot);
    },
    locations: () => locations,
    settings: () => settings,
    homeTimezone: AUCKLAND,
    forecastDays: 3,
    refreshMinutes: 60,
    log,
    clock: () => new Date(clock.now),
    every: () => () => undefined,
    ...options,
  });
  return {
    watcher,
    clock,
    failing,
    calls,
    saved,
    log,
    setSettings: (change: Partial<Settings>) => {
      settings = { ...settings, ...change };
    },
    setHolidays: (value: Gathered['holidays']) => {
      holidays = value;
    },
  };
}

const windowIds = (snapshot: Snapshot, id: string) =>
  snapshot.locations.find((entry) => entry.id === id)?.windows.map((window) => window.id);

describe('createWatcher', () => {
  it('refreshes every location at start, saves the snapshot and logs a line per location', async () => {
    const { watcher, calls, saved, log } = setup();
    await watcher.start();
    expect(calls).toEqual([{ ids: ['browns-bay', 'devonport'], refreshMinutes: 60 }]);
    expect(saved).toHaveLength(1);
    expect(watcher.snapshot()).toEqual({
      holidays: 'ok',
      locations: [
        expect.objectContaining({
          id: 'browns-bay',
          timezone: AUCKLAND,
          lastAttemptAt: START,
          lastSuccessAt: START,
          error: null,
        }),
        expect.objectContaining({ id: 'devonport', error: null }),
      ],
    });
    expect(windowIds(watcher.snapshot(), 'browns-bay')).toEqual(['browns-bay:2026-12-04T21:14Z']);
    expect(log.lines).toContain('info browns-bay: 2 high tides, 1 good window');
    expect(log.lines).toContain('info devonport: 2 high tides, 1 good window');
  });

  it('keeps the last windows of a location that fails, records why, and retries once a minute later', async () => {
    const { watcher, clock, failing, calls, log } = setup();
    await watcher.start();
    failing.add('browns-bay');
    clock.now = START + 60 * MINUTE;
    await watcher.tick();
    const entry = watcher.snapshot().locations[0];
    expect(entry).toMatchObject({
      id: 'browns-bay',
      lastAttemptAt: START + 60 * MINUTE,
      lastSuccessAt: START,
      error: 'weather: Open-Meteo: HTTP 503',
    });
    expect(entry?.windows).toHaveLength(1);
    expect(log.lines).toContain(
      'warn browns-bay: failed (weather: Open-Meteo: HTTP 503); keeping 1 window from 2026-12-03T19:00Z; retrying in 60 s',
    );

    // Not yet a minute: nothing to do.
    clock.now += 30_000;
    await watcher.tick();
    expect(calls).toHaveLength(2);

    clock.now += 30_000;
    await watcher.tick();
    expect(calls[2]?.ids).toEqual(['browns-bay']);
    expect(log.lines.at(-1)).toContain('trying again next round');

    // One retry only.
    clock.now += 5 * MINUTE;
    await watcher.tick();
    expect(calls).toHaveLength(3);
  });

  it('retries a single refresh that failed, and reuses a fresh weather cache when retrying', async () => {
    const { watcher, clock, failing, calls } = setup();
    await watcher.start();
    failing.add('devonport');
    await watcher.refresh(['devonport']);
    expect(calls[1]).toEqual({ ids: ['devonport'], refreshMinutes: 60 });
    clock.now += MINUTE;
    await watcher.tick();
    expect(calls[2]).toEqual({ ids: ['devonport'], refreshMinutes: 60 });
  });

  it('keeps the holidays when only a retry fails to get them', async () => {
    const { watcher, clock, failing, setHolidays } = setup();
    // Friday a holiday, so its tide counts as a rest day.
    setHolidays(ok([{ date: '2026-12-04', name: 'Test Day' }]));
    failing.add('devonport');
    await watcher.start();
    expect(windowIds(watcher.snapshot(), 'browns-bay')).toHaveLength(2);
    setHolidays(fail('Nager.Date: HTTP 500'));
    clock.now += MINUTE;
    await watcher.tick();
    expect(watcher.snapshot().holidays).toBe('ok');
    await watcher.recompute();
    expect(windowIds(watcher.snapshot(), 'browns-bay')).toHaveLength(2);
  });

  it('clears the error once the retry succeeds', async () => {
    const { watcher, clock, failing } = setup();
    failing.add('devonport');
    await watcher.start();
    expect(watcher.snapshot().locations[1]).toMatchObject({ lastSuccessAt: null, windows: [] });
    failing.clear();
    clock.now += MINUTE;
    await watcher.tick();
    expect(watcher.snapshot().locations[1]).toMatchObject({
      error: null,
      lastSuccessAt: START + MINUTE,
    });
  });

  it('refreshes once refresh_minutes have passed on the wall clock, however long the gap', async () => {
    const { watcher, clock, calls } = setup();
    await watcher.start();
    clock.now = START + 59 * MINUTE;
    await watcher.tick();
    expect(calls).toHaveLength(1);
    clock.now = START + 60 * MINUTE;
    await watcher.tick();
    expect(calls).toHaveLength(2);
    // Scheduled rounds always fetch weather; only the startup round reuses a fresh cache.
    expect(calls.map((call) => call.refreshMinutes)).toEqual([60, 0]);
    // A Mac asleep for 8 hours: the first check after waking refreshes.
    clock.now += 8 * 60 * MINUTE;
    await watcher.tick();
    expect(calls).toHaveLength(3);
  });

  it('refreshes at once when the clock goes backwards', async () => {
    const { watcher, clock, calls } = setup();
    await watcher.start();
    clock.now = START - 5 * MINUTE;
    await watcher.tick();
    expect(calls).toHaveLength(2);
  });

  it('recalculates from the data in memory without fetching', async () => {
    const { watcher, calls, saved, setSettings } = setup();
    await watcher.start();
    setSettings({ restDaysOnly: false });
    await watcher.recompute();
    expect(calls).toHaveLength(1);
    expect(saved).toHaveLength(2);
    expect(windowIds(watcher.snapshot(), 'browns-bay')).toEqual([
      'browns-bay:2026-12-03T21:30Z',
      'browns-bay:2026-12-04T21:14Z',
    ]);
    expect(watcher.snapshot().locations[0]?.lastSuccessAt).toBe(START);
  });

  it('does not fetch or keep paused, expired and removed locations', async () => {
    const initial: Snapshot = {
      holidays: 'ok',
      locations: ['gone', 'browns-bay'].map((id) => ({
        id,
        timezone: AUCKLAND,
        lastAttemptAt: 0,
        lastSuccessAt: 0,
        error: null,
        windows: [],
      })),
    };
    const locations = [
      location('browns-bay'),
      location('paused', { paused: true }),
      location('expired', { expires: '2026-12-03' }),
    ];
    const { watcher, calls } = setup({ initial, locations: () => locations });
    expect(watcher.snapshot().locations.map((entry) => entry.id)).toEqual(['browns-bay']);
    await watcher.start();
    expect(calls[0]?.ids).toEqual(['browns-bay']);
  });

  it('counts weekends only when the holidays are unavailable, without failing a location', async () => {
    const { watcher, setHolidays, log } = setup();
    setHolidays(fail('Nager.Date: HTTP 500'));
    await watcher.start();
    expect(watcher.snapshot().holidays).toBe('unavailable');
    expect(watcher.snapshot().locations.every((entry) => entry.error === null)).toBe(true);
    expect(log.lines).toContain(
      'warn Holidays unavailable (Nager.Date: HTTP 500); counting weekends only',
    );
  });

  it('runs jobs one at a time, so a recalculation during a refresh loses nothing', async () => {
    let release = () => undefined as void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let active = 0;
    let overlapped = false;
    const { watcher, clock, setSettings } = setup({
      gather: async (picked) => {
        active += 1;
        if (active > 1) overlapped = true;
        await blocked;
        active -= 1;
        return {
          locations: picked.map((loc) => goodData(loc)),
          holidays: ok([]),
        };
      },
    });
    const started = watcher.start();
    clock.now += 61 * MINUTE;
    setSettings({ restDaysOnly: false });
    const recomputed = watcher.recompute();
    const ticked = watcher.tick();
    release();
    await Promise.all([started, recomputed, ticked]);
    expect(overlapped).toBe(false);
    // The refresh's entries survive, recalculated with the new setting.
    expect(watcher.snapshot().locations.map((entry) => entry.id)).toEqual([
      'browns-bay',
      'devonport',
    ]);
    expect(windowIds(watcher.snapshot(), 'devonport')).toHaveLength(2);
  });

  it('does not queue a second round while one is waiting', async () => {
    const { watcher, clock, calls } = setup();
    const started = watcher.start();
    clock.now += 2 * 60 * MINUTE;
    await Promise.all([started, watcher.tick(), watcher.tick()]);
    expect(calls).toHaveLength(1);
  });

  it('on stop, waits for the running job, drops queued ones and stops checking', async () => {
    let tickerStopped = false;
    let release = () => undefined as void;
    const gathered: string[][] = [];
    const { watcher, saved } = setup({
      every: () => () => {
        tickerStopped = true;
      },
      gather: async (picked) => {
        gathered.push(picked.map((loc) => loc.id));
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { locations: picked.map((loc) => goodData(loc)), holidays: ok([]) };
      },
    });
    const started = watcher.start();
    const queued = watcher.refresh(['devonport']);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const stopping = watcher.stop(1000);
    release();
    expect(await stopping).toBe('done');
    await Promise.all([started, queued]);
    expect(tickerStopped).toBe(true);
    // The running round finished and was saved; the queued refresh never ran.
    expect(saved).toHaveLength(1);
    expect(gathered).toEqual([['browns-bay', 'devonport']]);
    await watcher.tick();
    expect(gathered).toHaveLength(1);
  });

  it('gives up waiting after the timeout', async () => {
    const { watcher } = setup({ gather: () => new Promise<Gathered>(() => undefined) });
    void watcher.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await watcher.stop(20)).toBe('timeout');
  });

  it('runs other jobs in the same queue, after the refresh in progress', async () => {
    let release = () => undefined as void;
    const order: string[] = [];
    const { watcher } = setup({
      gather: async (picked) => {
        order.push('gather');
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { locations: picked.map((loc) => goodData(loc)), holidays: ok([]) };
      },
    });
    const started = watcher.start();
    const job = watcher.run(async () => {
      order.push('job');
      return 42;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(['gather']);
    release();
    expect(await job).toBe(42);
    await started;
    expect(order).toEqual(['gather', 'job']);
  });

  it('passes a failing job error to its caller and keeps going', async () => {
    const { watcher } = setup();
    await expect(
      watcher.run(async () => {
        throw new Error('disk full');
      }),
    ).rejects.toThrow('disk full');
    expect(await watcher.run(async () => 'next')).toBe('next');
  });

  it('rejects jobs dropped by stop', async () => {
    const { watcher } = setup({ gather: () => new Promise<Gathered>(() => undefined) });
    void watcher.start();
    const job = watcher.run(async () => 'never');
    await watcher.stop(10);
    await expect(job).rejects.toBeInstanceOf(WatcherStoppedError);
  });

  it('skips a single refresh of a location no longer in the list', async () => {
    const { watcher, calls, saved } = setup();
    await watcher.refresh(['gone']);
    expect(calls).toEqual([]);
    expect(saved).toEqual([]);
  });

  it('lets a job recalculate and forget a location within its own step', async () => {
    const { watcher, saved, setSettings } = setup();
    await watcher.start();
    await watcher.run(async (tools) => {
      setSettings({ restDaysOnly: false });
      await tools.recompute();
      await tools.forget('devonport');
    });
    expect(windowIds(watcher.snapshot(), 'browns-bay')).toHaveLength(2);
    expect(watcher.snapshot().locations.map((entry) => entry.id)).toEqual(['browns-bay']);
    expect(saved.at(-1)).toEqual(watcher.snapshot());
  });
});

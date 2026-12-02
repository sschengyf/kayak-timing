import { type Logger, ok } from '#/infra/index.js';
import { type Location, locationState } from '#/locations/index.js';
import type { Holiday, Settings } from '#/settings/index.js';
import { applyOutcomes, type Outcome } from './apply.js';
import { describeFailure, describeSuccess } from './describe.js';
import { evaluate, type LocationInputs, usableInputs } from './evaluate.js';
import type { Gathered } from './gather.js';
import { keepLocations, type Snapshot } from './snapshot.js';

/** How often the wall clock is checked; see PLAN.md section 3 ("定时用墙上时钟"). */
export const CHECK_INTERVAL_MS = 60_000;
const RETRY_AFTER_MS = 60_000;

export interface WatcherOptions {
  initial: Snapshot;
  gather: (
    locations: readonly Location[],
    options: { now: Date; refreshMinutes: number },
  ) => Promise<Gathered>;
  saveSnapshot: (snapshot: Snapshot) => Promise<void>;
  /** Read at every job, so runtime changes (stage 5b) take effect. */
  locations: () => readonly Location[];
  settings: () => Settings;
  homeTimezone: string;
  forecastDays: number;
  refreshMinutes: number;
  log: Logger;
  clock: () => Date;
  /** Calls `tick` every `ms`; returns a function that stops it. */
  every: (tick: () => void, ms: number) => () => void;
}

/** Rejects the jobs `stop` dropped before they ran. */
export class WatcherStoppedError extends Error {
  override name = 'WatcherStoppedError';
  constructor() {
    super('the watcher has stopped');
  }
}

/** What a job given to `run` may do within the same step of the queue. */
export interface JobTools {
  /** Recalculates from the data in memory, as `recompute` does. */
  recompute(): Promise<void>;
  /** Drops what is known about a location (its data and snapshot entry) and saves the snapshot. */
  forget(id: string): Promise<void>;
}

export interface Watcher {
  /** Queues a full refresh and starts checking the clock every minute. */
  start(): Promise<void>;
  /** The once-a-minute check; resolves when the work it queued is done. */
  tick(): Promise<void>;
  /** Refreshes these locations now, e.g. one just added or resumed. */
  refresh(ids: readonly string[]): Promise<void>;
  /** Recalculates from the data in memory, without fetching, e.g. after a settings change. */
  recompute(): Promise<void>;
  /**
   * Runs a job in the same queue, e.g. a change to the locations, so it never
   * interleaves with a refresh; a recalculation it asks for happens in the same
   * step. Rejects with WatcherStoppedError if the watcher stops before it runs.
   */
  run<T>(job: (tools: JobTools) => Promise<T>): Promise<T>;
  snapshot(): Snapshot;
  /** Stops checking, drops queued work and waits up to `timeoutMs` for the running job. */
  stop(timeoutMs: number): Promise<'done' | 'timeout'>;
}

type RefreshKind = 'round' | 'single' | 'retry';

export function createWatcher(options: WatcherOptions): Watcher {
  const { log } = options;
  const refreshMs = options.refreshMinutes * 60_000;
  // The only mutable state; every change happens inside a queued job.
  let snapshot = options.initial;
  const inputs = new Map<string, LocationInputs>();
  let holidays: Holiday[] | undefined;
  let lastRoundAt: number | undefined;
  let firstRound = true;
  let roundQueued = false;
  const retryAt = new Map<string, number>();
  let stopped = false;
  let stopTicking: (() => void) | undefined;
  let tail: Promise<void> = Promise.resolve();
  let running: Promise<void> | undefined;

  function enqueue(job: () => Promise<void>): Promise<void> {
    tail = tail.then(async () => {
      if (stopped) return;
      running = job().catch((error: unknown) => log.error('Watcher job failed', error));
      await running;
      running = undefined;
    });
    return tail;
  }

  const knownTimezone = (location: Location) =>
    location.timezone ??
    inputs.get(location.id)?.timezone ??
    snapshot.locations.find((entry) => entry.id === location.id)?.timezone ??
    undefined;

  const activeLocations = (now: Date) =>
    options.locations().filter((location) => {
      const timezone = knownTimezone(location);
      return locationState({ ...location, timezone }, now, options.homeTimezone) === 'active';
    });

  // A saved snapshot may hold locations since removed from config.toml, paused or expired.
  snapshot = keepLocations(
    snapshot,
    activeLocations(options.clock()).map((location) => location.id),
  );

  // Data kept for recalculation, only for locations still active.
  function dropInputsExcept(activeIds: readonly string[]): void {
    for (const id of inputs.keys()) if (!activeIds.includes(id)) inputs.delete(id);
  }

  const evaluateOptions = (now: Date) => ({
    holidays,
    settings: options.settings(),
    now,
    forecastDays: options.forecastDays,
  });

  async function runRefresh(kind: RefreshKind, ids?: readonly string[]): Promise<void> {
    const now = options.clock();
    const active = activeLocations(now);
    const targets = ids === undefined ? active : active.filter((item) => ids.includes(item.id));
    // E.g. a location deleted or paused between queueing and running.
    if (kind !== 'round' && targets.length === 0) return;
    if (kind === 'round') {
      lastRoundAt = now.getTime();
      retryAt.clear();
      log.info(`Refreshing ${targets.length} location(s)`);
    }
    // Scheduled rounds always fetch weather: a retry or single refresh in
    // between leaves a cache younger than refresh_minutes that would
    // otherwise be skipped, leaving the data up to twice as old. The first
    // round (at startup), retries and single refreshes reuse a fresh cache.
    const refreshMinutes = kind === 'round' && !firstRound ? 0 : options.refreshMinutes;
    if (kind === 'round') firstRound = false;
    const gathered = await options.gather(targets, { now, refreshMinutes });
    // Only a full round decides that holidays are unavailable; a failed
    // retry keeps what every other location was calculated with.
    let holidayState = snapshot.holidays;
    if (gathered.holidays.ok) {
      holidays = gathered.holidays.data;
      holidayState = 'ok';
    } else if (kind === 'round') {
      holidays = undefined;
      holidayState = 'unavailable';
      log.warn(`Holidays unavailable (${gathered.holidays.reason}); counting weekends only`);
    }
    const outcomes = gathered.locations.map((data): Outcome => {
      const { id } = data.location;
      const timezone = data.timezone?.timezone ?? null;
      const usable = usableInputs(data);
      if (!usable.ok) return { id, timezone, windows: usable };
      inputs.set(id, usable.data);
      const result = evaluate(data.location, usable.data, evaluateOptions(now));
      log.info(describeSuccess(id, result));
      return { id, timezone, windows: ok(result.windows) };
    });
    const activeIds = active.map((item) => item.id);
    dropInputsExcept(activeIds);
    snapshot = applyOutcomes(snapshot, outcomes, activeIds, holidayState, now);
    const willRetry = kind !== 'retry';
    for (const entry of snapshot.locations) {
      if (!outcomes.some((outcome) => outcome.id === entry.id && !outcome.windows.ok)) continue;
      if (willRetry) retryAt.set(entry.id, now.getTime() + RETRY_AFTER_MS);
      log.warn(describeFailure(entry, willRetry));
    }
    await options.saveSnapshot(snapshot);
    if (kind === 'round') log.info('Refresh done');
  }

  async function runRecompute(): Promise<void> {
    const now = options.clock();
    const active = activeLocations(now);
    const activeIds = active.map((item) => item.id);
    dropInputsExcept(activeIds);
    snapshot = {
      ...snapshot,
      locations: active.flatMap((location) => {
        const entry = snapshot.locations.find((item) => item.id === location.id);
        if (entry === undefined) return [];
        const data = inputs.get(location.id);
        if (data === undefined) return [entry];
        return [{ ...entry, windows: evaluate(location, data, evaluateOptions(now)).windows }];
      }),
    };
    await options.saveSnapshot(snapshot);
  }

  async function forget(id: string): Promise<void> {
    inputs.delete(id);
    retryAt.delete(id);
    snapshot = { ...snapshot, locations: snapshot.locations.filter((entry) => entry.id !== id) };
    await options.saveSnapshot(snapshot);
  }

  const tools: JobTools = { recompute: runRecompute, forget };

  function queueRound(): Promise<void> {
    roundQueued = true;
    return enqueue(async () => {
      try {
        await runRefresh('round');
      } finally {
        roundQueued = false;
      }
    });
  }

  // Due after refresh_minutes, or at once if the clock went backwards.
  const roundDue = (now: number) =>
    lastRoundAt === undefined || now - lastRoundAt >= refreshMs || now < lastRoundAt;

  function tick(): Promise<void> {
    if (stopped || roundQueued) return Promise.resolve();
    const now = options.clock().getTime();
    if (roundDue(now)) return queueRound();
    const due = [...retryAt].filter(([, at]) => at <= now).map(([id]) => id);
    if (due.length === 0) return Promise.resolve();
    for (const id of due) retryAt.delete(id);
    return enqueue(() => runRefresh('retry', due));
  }

  return {
    start() {
      const first = queueRound();
      stopTicking = options.every(() => void tick(), CHECK_INTERVAL_MS);
      return first;
    },
    tick,
    refresh: (ids) => enqueue(() => runRefresh('single', ids)),
    recompute: () => enqueue(runRecompute),
    run<T>(job: (jobTools: JobTools) => Promise<T>) {
      return new Promise<T>((resolve, reject) => {
        void enqueue(async () => {
          try {
            resolve(await job(tools));
          } catch (error) {
            reject(error as Error);
          }
          // Settles nothing if the job ran; otherwise the watcher had stopped.
        }).then(() => reject(new WatcherStoppedError()));
      });
    },
    snapshot: () => snapshot,
    async stop(timeoutMs) {
      stopped = true;
      stopTicking?.();
      if (running === undefined) return 'done';
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), timeoutMs);
      });
      const result = await Promise.race([running.then(() => 'done' as const), timeout]);
      clearTimeout(timer);
      return result;
    },
  };
}

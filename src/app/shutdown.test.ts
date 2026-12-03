import { describe, expect, it } from 'vitest';
import { recordingLogger } from '../../test/helpers.js';
import { createShutdown } from './shutdown.js';

function setup(stop: (ms: number) => Promise<'done' | 'timeout'>) {
  const events: string[] = [];
  const log = recordingLogger();
  const shutdown = createShutdown({
    closeServer: () => {
      events.push('close server');
    },
    stop: async (ms) => {
      events.push('stop watcher');
      return stop(ms);
    },
    lock: {
      release: async () => {
        events.push('release');
      },
      releaseSync: () => {
        events.push('releaseSync');
      },
    },
    log,
    exit: (code) => {
      events.push(`exit ${code}`);
    },
    waitMs: 10_000,
  });
  return { shutdown, events, log };
}

describe('createShutdown', () => {
  it('stops accepting requests, waits for the watcher, releases the lock and exits 0', async () => {
    const { shutdown, events } = setup(async () => 'done');
    await shutdown('SIGTERM');
    expect(events).toEqual(['close server', 'stop watcher', 'release', 'exit 0']);
  });

  it('says so when the refresh did not finish in time, and still exits 0', async () => {
    const { shutdown, events, log } = setup(async () => 'timeout');
    await shutdown('SIGTERM');
    expect(events).toEqual(['close server', 'stop watcher', 'release', 'exit 0']);
    expect(log.lines).toContain('warn Refresh still running after 10 s; exiting anyway');
  });

  it('exits 1 at once on a second signal while waiting', async () => {
    let finish = (_result: 'done') => undefined as void;
    const { shutdown, events } = setup(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const first = shutdown('SIGINT');
    await shutdown('SIGINT');
    expect(events).toEqual(['close server', 'stop watcher', 'releaseSync', 'exit 1']);
    finish('done');
    await first;
  });
});

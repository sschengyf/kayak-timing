import type { Lock, Logger } from '#/infra/index.js';

export interface ShutdownDeps {
  /** Stops accepting HTTP connections. */
  closeServer: () => void;
  /** Stops the watcher, waiting up to `ms` for a running refresh. */
  stop: (ms: number) => Promise<'done' | 'timeout'>;
  lock: Lock;
  log: Logger;
  exit: (code: number) => void;
  waitMs: number;
}

/**
 * The signal handler: the first signal stops accepting requests, waits for a refresh in progress, then
 * releases the lock and exits 0; another signal while waiting exits 1 at once.
 */
export function createShutdown(deps: ShutdownDeps): (signal: string) => Promise<void> {
  const { log } = deps;
  let stopping = false;
  return async (signal) => {
    if (stopping) {
      log.warn(`Received ${signal} again; exiting now`);
      deps.lock.releaseSync();
      deps.exit(1);
      return;
    }
    stopping = true;
    deps.closeServer();
    log.info(`Received ${signal}; waiting for a refresh in progress`);
    if ((await deps.stop(deps.waitMs)) === 'timeout') {
      log.warn(`Refresh still running after ${deps.waitMs / 1000} s; exiting anyway`);
    }
    await deps.lock.release();
    log.info('Stopped');
    deps.exit(0);
  };
}

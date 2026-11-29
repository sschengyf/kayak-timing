import { logger } from '#/infra/index.js';

// Stage 1 skeleton: the service only starts and shuts down cleanly. The
// watcher (stage 5a) and the HTTP API (stage 5b) plug in here.
const IDLE_TICK_MS = 60_000;

export function start(): void {
  // Keeps the event loop alive until a signal arrives; the watcher's
  // once-a-minute check takes over this role in stage 5a.
  const idle = setInterval(() => undefined, IDLE_TICK_MS);
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info(`Received ${signal}, shutting down`);
    clearInterval(idle);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  logger.info('kayak started (stage 1 skeleton: no data or API yet)');
}

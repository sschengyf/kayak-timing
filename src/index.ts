import { start, StartupError } from '#/app/index.js';
import { logger } from '#/infra/index.js';

start(process.env, process.cwd()).catch((error: unknown) => {
  if (error instanceof StartupError) logger.error(error.message);
  else logger.error('Failed to start', error);
  // Exit outright: timers set up before the failure would keep the process alive.
  process.exit(1);
});

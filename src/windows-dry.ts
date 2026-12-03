import { StartupError, windowsDry } from '#/app/index.js';
import { logger } from '#/infra/index.js';

windowsDry(process.env, process.cwd(), process.argv.slice(2), (line) => {
  process.stdout.write(`${line}\n`);
}).catch((error: unknown) => {
  if (error instanceof StartupError) logger.error(error.message);
  else logger.error('windows:dry failed', error);
  process.exit(1);
});

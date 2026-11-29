import { start } from '#/app/index.js';
import { logger } from '#/infra/index.js';

try {
  start();
} catch (error: unknown) {
  logger.error('Failed to start', error);
  process.exitCode = 1;
}

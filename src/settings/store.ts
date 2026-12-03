import { join } from 'node:path';
import { readDataFile, type Result, writeDataFile } from '#/infra/index.js';
import { type SettingsFile, SettingsFileSchema } from './schema.js';

const FILE_NAME = 'settings.json';

export function readSettingsFile(dataDir: string): Promise<Result<SettingsFile | undefined>> {
  return readDataFile(join(dataDir, FILE_NAME), SettingsFileSchema);
}

export function writeSettingsFile(dataDir: string, file: SettingsFile): Promise<void> {
  return writeDataFile(join(dataDir, FILE_NAME), file);
}

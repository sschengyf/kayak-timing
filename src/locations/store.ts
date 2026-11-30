import { join } from 'node:path';
import { readDataFile, type Result, writeDataFile } from '#/infra/index.js';
import { type LocationsFile, LocationsFileSchema } from './schema.js';

const FILE_NAME = 'locations.json';

export function readLocationsFile(dataDir: string): Promise<Result<LocationsFile | undefined>> {
  return readDataFile(join(dataDir, FILE_NAME), LocationsFileSchema);
}

export function writeLocationsFile(dataDir: string, file: LocationsFile): Promise<void> {
  return writeDataFile(join(dataDir, FILE_NAME), file);
}

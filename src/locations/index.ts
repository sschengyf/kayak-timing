// Public API of locations/.
export { sameCoordinates } from './coordinates.js';
export { mergeLocations } from './merge.js';
export type { Location } from './merge.js';
export { ConfigLocationSchema, DefaultsSchema } from './schema.js';
export type {
  ConfigLocation,
  DefaultsConfig,
  LocationsFile,
  ThresholdKey,
  Thresholds,
  WindSector,
} from './schema.js';
export { locationState } from './state.js';
export type { LocationState } from './state.js';
export { readLocationsFile, writeLocationsFile } from './store.js';

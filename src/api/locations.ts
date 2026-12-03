import {
  type Location,
  LocationIdSchema,
  type RuntimeLocation,
  sameCoordinates,
} from '#/locations/index.js';
import {
  type LocationsResponse,
  PatchLocationBodySchema,
  PutLocationBodySchema,
} from './schemas.js';
import type { Change } from './store.js';
import { type ApiDeps, type ApiResponse, errorResponse, type Handler, json } from './types.js';
import { invalid, locationView } from './views.js';

/** The location as answered; called inside the queued job that kept it, so it exists. */
function viewOf(id: string, deps: ApiDeps) {
  const location = deps.store.locations().find((item) => item.id === id);
  if (location === undefined) throw new Error(`location ${id} vanished`);
  return locationView(location, deps.watcher.snapshot(), deps.clock(), deps.homeTimezone);
}

/**
 * Whether a replacement is somewhere else as far as the data goes: then the
 * old place's tides, weather and windows must not stand in for it.
 */
function movedPlace(before: Location, after: RuntimeLocation): boolean {
  return (
    !sameCoordinates(before, after) ||
    before.tideSource !== after.tideSource ||
    before.timezone !== after.timezone
  );
}

const refused = (change: Change<unknown> & { ok: false }): ApiResponse =>
  errorResponse(change.status, change.reason);

/** The id from the path, or a 400 response. */
function pathId(params: Record<string, string>): { id: string } | { response: ApiResponse } {
  const parsed = LocationIdSchema.safeParse(params.id);
  return parsed.success
    ? { id: parsed.data }
    : { response: invalid(parsed.error.issues, 'location id') };
}

export const getLocations: Handler = (_request, deps) => {
  const snapshot = deps.watcher.snapshot();
  const now = deps.clock();
  const body: LocationsResponse = {
    locations: deps.store
      .locations()
      .map((location) => locationView(location, snapshot, now, deps.homeTimezone)),
  };
  return json(200, body);
};

/** PUT /v1/locations/<id>: answers once saved; the refresh runs in the background. */
export const putLocation: Handler = async (request, deps) => {
  const path = pathId(request.params);
  if ('response' in path) return path.response;
  const parsed = PutLocationBodySchema.safeParse(request.body);
  if (!parsed.success) return invalid(parsed.error.issues, 'body');
  const entry: RuntimeLocation = { id: path.id, ...parsed.data };
  const result = await deps.watcher.run(async (tools) => {
    const before = deps.store.locations().find((item) => item.id === path.id);
    const change = await deps.store.putLocation(entry);
    if (!change.ok) return change;
    // Shown as "not refreshed yet" until its refresh, rather than as the old place.
    if (before !== undefined && movedPlace(before, entry)) await tools.forget(path.id);
    return { ...change, view: viewOf(path.id, deps) };
  });
  if (!result.ok) return refused(result);
  deps.log.info(`Location ${path.id} ${result.data} at runtime`);
  void deps.watcher.refresh([path.id]);
  return json(result.data === 'created' ? 201 : 200, result.view);
};

/** PATCH /v1/locations/<id>: pausing recalculates before answering; resuming refreshes in the background. */
export const patchLocation: Handler = async (request, deps) => {
  const path = pathId(request.params);
  if ('response' in path) return path.response;
  const parsed = PatchLocationBodySchema.safeParse(request.body);
  if (!parsed.success) return invalid(parsed.error.issues, 'body');
  const { paused } = parsed.data;
  const result = await deps.watcher.run(async (tools) => {
    const change = await deps.store.setPaused(path.id, paused);
    if (!change.ok) return change;
    if (change.data === 'changed' && paused) await tools.recompute();
    return { ...change, view: viewOf(path.id, deps) };
  });
  if (!result.ok) return refused(result);
  if (result.data === 'changed') {
    deps.log.info(`Location ${path.id} ${paused ? 'paused' : 'resumed'}`);
    if (!paused) void deps.watcher.refresh([path.id]);
  }
  return json(200, result.view);
};

/** DELETE /v1/locations/<id>: removes a runtime location with its caches and snapshot entry. */
export const deleteLocation: Handler = async (request, deps) => {
  const path = pathId(request.params);
  if ('response' in path) return path.response;
  const change = await deps.watcher.run(async (tools) => {
    const removed = await deps.store.deleteLocation(path.id);
    if (!removed.ok) return removed;
    await deps.forgetLocation(path.id);
    await tools.recompute();
    return removed;
  });
  if (!change.ok) return refused(change);
  deps.log.info(`Location ${path.id} deleted`);
  return { status: 204 };
};

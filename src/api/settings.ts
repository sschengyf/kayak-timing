import type { Settings } from '#/settings/index.js';
import { PatchSettingsBodySchema, type SettingsResponse } from './schemas.js';
import { type Handler, json } from './types.js';
import { invalid } from './views.js';

const view = ({ restDaysOnly, restDaysOnlySource }: Settings): SettingsResponse => ({
  restDaysOnly,
  restDaysOnlySource,
});

export const getSettings: Handler = (_request, deps) => json(200, view(deps.store.settings()));

/** PATCH /v1/settings: saved, then recalculated from memory before answering. */
export const patchSettings: Handler = async (request, deps) => {
  const parsed = PatchSettingsBodySchema.safeParse(request.body);
  if (!parsed.success) return invalid(parsed.error.issues, 'body');
  const { restDaysOnly } = parsed.data;
  // One step of the queue, so the windows always match the setting answered with.
  const settings = await deps.watcher.run(async (tools) => {
    await deps.store.setRestDaysOnly(restDaysOnly);
    await tools.recompute();
    return deps.store.settings();
  });
  deps.log.info(`Rest days only switched ${restDaysOnly ? 'on' : 'off'}`);
  return json(200, view(settings));
};

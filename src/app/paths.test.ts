import { describe, expect, it } from 'vitest';
import { resolvePaths } from './paths.js';

describe('resolvePaths', () => {
  it('defaults to config.toml and data/ in the working directory', () => {
    expect(resolvePaths({}, '/app')).toEqual({ config: '/app/config.toml', dataDir: '/app/data' });
  });

  it('takes both from the environment, relative to the working directory', () => {
    expect(
      resolvePaths({ KAYAK_CONFIG: 'test/config.toml', KAYAK_DATA_DIR: '/srv/kayak' }, '/app'),
    ).toEqual({ config: '/app/test/config.toml', dataDir: '/srv/kayak' });
  });
});

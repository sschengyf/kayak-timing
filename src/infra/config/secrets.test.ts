import { describe, expect, it } from 'vitest';
import { loadSecrets } from './secrets.js';

const TOKEN = 'a'.repeat(64);

describe('loadSecrets', () => {
  it('reads both secrets from the environment', () => {
    expect(loadSecrets({ NIWA_API_KEY: ' niwa-key ', KAYAK_API_TOKEN: TOKEN })).toEqual({
      ok: true,
      data: { niwaApiKey: 'niwa-key', apiToken: TOKEN },
    });
  });

  it('lists every missing or blank variable with a hint, without any values', () => {
    const result = loadSecrets({ NIWA_API_KEY: '  ' });
    expect(result.ok).toBe(false);
    const reason = !result.ok ? result.reason : '';
    expect(reason).toContain('.env');
    expect(reason).toContain('NIWA_API_KEY (the key from the NIWA developer portal)');
    expect(reason).toContain('KAYAK_API_TOKEN (generate one with: openssl rand -hex 32)');
  });

  it('refuses a token too short to be safe', () => {
    const result = loadSecrets({ NIWA_API_KEY: 'niwa-key', KAYAK_API_TOKEN: 'abc' });
    expect(!result.ok && result.reason).toBe(
      'KAYAK_API_TOKEN must be at least 32 characters; generate one with: openssl rand -hex 32',
    );
  });
});

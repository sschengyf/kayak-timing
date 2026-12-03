import { fail, ok, type Result } from '../result.js';

export interface Secrets {
  niwaApiKey: string;
  apiToken: string;
}

const REQUIRED = {
  niwaApiKey: ['NIWA_API_KEY', 'the key from the NIWA developer portal'],
  apiToken: ['KAYAK_API_TOKEN', 'generate one with: openssl rand -hex 32'],
} as const;

// Long enough not to be guessed, and above the logger's minimum for redaction.
const MIN_TOKEN_LENGTH = 32;

/** Secrets come only from the environment (.env locally, env_file in Docker). */
export function loadSecrets(env: Readonly<Record<string, string | undefined>>): Result<Secrets> {
  const missing = Object.values(REQUIRED).filter(([name]) => !env[name]?.trim());
  if (missing.length > 0) {
    const lines = missing.map(([name, hint]) => `  - ${name} (${hint})`).join('\n');
    return fail(`Missing environment variables; put them in .env (see .env.example):\n${lines}`);
  }
  const [tokenName, tokenHint] = REQUIRED.apiToken;
  if (env[tokenName]!.trim().length < MIN_TOKEN_LENGTH) {
    return fail(`${tokenName} must be at least ${MIN_TOKEN_LENGTH} characters; ${tokenHint}`);
  }
  return ok({
    niwaApiKey: env[REQUIRED.niwaApiKey[0]]!.trim(),
    apiToken: env[REQUIRED.apiToken[0]]!.trim(),
  });
}

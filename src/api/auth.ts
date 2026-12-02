import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (text: string) => createHash('sha256').update(text).digest();

/**
 * Whether the Authorization header carries the token. Both sides are hashed
 * first, so the comparison takes the same time whatever the length.
 */
export function isAuthorized(header: string | undefined, token: string): boolean {
  // The scheme is case-insensitive (RFC 9110); the token is not.
  const match = /^Bearer (.+)$/i.exec(header ?? '');
  const given = match?.[1] ?? '';
  return timingSafeEqual(digest(given), digest(token));
}

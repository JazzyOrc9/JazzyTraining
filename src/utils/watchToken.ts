import crypto from 'node:crypto';

const TOKEN_PREFIX = 'jt1';
const UID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;
const NONCE_REGEX = /^[a-f0-9]{12,32}$/i;

function computeSignature(uid: string, nonce: string, signingKey: string): string {
  return crypto
    .createHmac('sha256', signingKey)
    .update(`jazzy-watch:${TOKEN_PREFIX}:${uid}:${nonce}`)
    .digest('base64url');
}

/**
 * Generates a restart-safe, per-user signed Apple Watch webhook token.
 * Format: jt1.<uid>.<nonce>.<hmac-sha256-b64url>
 */
export function issuePersonalWatchToken(uid: string, signingKey: string): string {
  if (!UID_REGEX.test(uid)) {
    throw new Error('Invalid user UID for watch token');
  }
  if (!signingKey || signingKey.length < 8) {
    throw new Error('Server signing key is unavailable');
  }
  const nonce = crypto.randomBytes(8).toString('hex');
  const sig = computeSignature(uid, nonce, signingKey);
  return `${TOKEN_PREFIX}.${uid}.${nonce}.${sig}`;
}

/**
 * Verifies a signed personal Apple Watch token in constant time and returns its bound UID.
 */
export function verifyPersonalWatchToken(
  token: string,
  signingKey: string
): { uid: string; nonce: string } | null {
  const trimmed = token.trim();
  if (!trimmed || !signingKey || signingKey.length < 8) return null;

  const parts = trimmed.split('.');
  if (parts.length !== 4) return null;

  const [prefix, uid, nonce, providedSig] = parts;
  if (prefix !== TOKEN_PREFIX) return null;
  if (!UID_REGEX.test(uid) || !NONCE_REGEX.test(nonce) || !providedSig) return null;

  const expectedSig = computeSignature(uid, nonce, signingKey);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  return { uid, nonce };
}

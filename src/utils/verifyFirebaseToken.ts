import crypto from 'node:crypto';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> | null = null;
let certsExpiresAt = 0;

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < certsExpiresAt) {
    return cachedCerts;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (HTTP ${res.status})`);
  }

  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(300, Number(maxAgeMatch[1]))) : 3600;

  cachedCerts = certs;
  certsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

export function verifyJwtSignatureWithCert(
  signingInput: string,
  signatureB64Url: string,
  pemCert: string
): boolean {
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signingInput);
    verifier.end();
    const signature = base64UrlDecode(signatureB64Url);
    return verifier.verify(pemCert, signature);
  } catch {
    return false;
  }
}

export function parseAndValidateFirebaseClaims(
  payload: Record<string, unknown>,
  expectedProjectId: string,
  nowSec = Math.floor(Date.now() / 1000)
): VerifiedFirebaseUser | null {
  const aud = payload.aud;
  const iss = payload.iss;
  const sub = payload.sub;
  const exp = payload.exp;
  const iat = payload.iat;

  if (aud !== expectedProjectId) return null;
  if (iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128) return null;
  if (typeof exp !== 'number' || exp <= nowSec) return null;
  if (typeof iat !== 'number' || iat > nowSec + 300) return null;

  const email = typeof payload.email === 'string' ? payload.email : null;
  const emailVerified = payload.email_verified === true;
  if (!emailVerified) return null;

  return {
    uid: sub,
    email,
    emailVerified,
  };
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256) using Google's
 * official public X.509 certificates, with zero IAM or firebase-admin dependency.
 */
export async function verifyFirebaseIdToken(
  token: string,
  expectedProjectId: string
): Promise<VerifiedFirebaseUser | null> {
  const trimmed = token.trim();
  if (!trimmed || !expectedProjectId) return null;

  const parts = trimmed.split('.');
  if (parts.length !== 3) return null;

  const [headerPart, payloadPart, sigPart] = parts;
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;

  try {
    header = JSON.parse(base64UrlDecode(headerPart).toString('utf8')) as Record<string, unknown>;
    payload = JSON.parse(base64UrlDecode(payloadPart).toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const claims = parseAndValidateFirebaseClaims(payload, expectedProjectId);
  if (!claims) return null;

  let certs = await fetchGooglePublicCerts();
  let cert = certs[header.kid];
  if (!cert) {
    // Key rotation fallback: force refresh once
    cachedCerts = null;
    certs = await fetchGooglePublicCerts();
    cert = certs[header.kid];
  }
  if (!cert) return null;

  const validSig = verifyJwtSignatureWithCert(`${headerPart}.${payloadPart}`, sigPart, cert);
  if (!validSig) return null;

  return claims;
}

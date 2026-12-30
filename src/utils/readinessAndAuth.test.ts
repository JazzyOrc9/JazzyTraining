import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  normalizeIsoDateString,
  mergeBiometricRecords,
  computeRollingBaselineForDate,
  assessReadiness,
  type BiometricRecord,
} from './readiness';
import {
  parseAndValidateFirebaseClaims,
  verifyJwtSignatureWithCert,
} from './verifyFirebaseToken';
import { issuePersonalWatchToken, verifyPersonalWatchToken } from './watchToken';

test('normalizeIsoDateString extracts YYYY-MM-DD and rejects invalid strings', () => {
  assert.equal(normalizeIsoDateString('2026-04-06'), '2026-04-06');
  assert.equal(normalizeIsoDateString(' 2026-04-06T08:15:00Z '), '2026-04-06');
  assert.equal(normalizeIsoDateString('06/04/2026'), null);
  assert.equal(normalizeIsoDateString(''), null);
});

test('mergeBiometricRecords combines Google Sheets and Apple Watch cleanly by date', () => {
  const fromSheets: BiometricRecord[] = [
    {
      date: '2026-04-01',
      hrvMs: 52,
      hrv30dAvg: 50,
      rhrBpm: 58,
      rhr30dAvg: 59,
      sleepHours: 7.4,
      source: 'sheets',
    },
    {
      date: '2026-04-02',
      hrvMs: 48,
      hrv30dAvg: 50,
      rhrBpm: 60,
      rhr30dAvg: 59,
      sleepHours: 6.5,
      source: 'sheets',
    },
  ];

  const fromWatch: BiometricRecord[] = [
    {
      date: '2026-04-02T07:00:00Z',
      hrvMs: 55,
      hrv30dAvg: 51,
      rhrBpm: 56,
      rhr30dAvg: 58,
      sleepHours: 7.8,
      source: 'apple_watch',
    },
    {
      date: '2026-04-03',
      hrvMs: 60,
      hrv30dAvg: 52,
      rhrBpm: 55,
      rhr30dAvg: 58,
      sleepHours: 8.0,
      source: 'apple_watch',
    },
  ];

  const merged = mergeBiometricRecords(fromSheets, fromWatch);
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((r) => r.date),
    ['2026-04-01', '2026-04-02', '2026-04-03']
  );
  assert.equal(merged[0].source, 'sheets');
  assert.equal(merged[1].source, 'apple_watch');
  assert.equal(merged[1].hrvMs, 55);
  assert.equal(merged[2].source, 'apple_watch');
});

test('computeRollingBaselineForDate computes accurate baselines for empty, short, and 7+ day histories', () => {
  assert.deepEqual(computeRollingBaselineForDate([], '2026-04-06', 54.25, 61.34), {
    hrv30dAvg: 54.3,
    rhr30dAvg: 61.3,
  });

  const shortHistory: BiometricRecord[] = [
    { date: '2026-04-01', hrvMs: 45, hrv30dAvg: 50, rhrBpm: 60, rhr30dAvg: 58, sleepHours: 7 },
    { date: '2026-04-02', hrvMs: 47, hrv30dAvg: 51, rhrBpm: 59, rhr30dAvg: 57, sleepHours: 7.5 },
  ];
  assert.deepEqual(computeRollingBaselineForDate(shortHistory, '2026-04-03', 40, 65), {
    hrv30dAvg: 51,
    rhr30dAvg: 57,
  });

  const tenDayHistory: BiometricRecord[] = Array.from({ length: 10 }, (_, idx) => ({
    date: `2026-03-${String(idx + 1).padStart(2, '0')}`,
    hrvMs: 50 + idx,
    hrv30dAvg: 50,
    rhrBpm: 60 - (idx % 2),
    rhr30dAvg: 60,
    sleepHours: 7.5,
  }));
  // Mean HRV = (50+59)/2 = 54.5, Mean RHR = 59.5
  assert.deepEqual(computeRollingBaselineForDate(tenDayHistory, '2026-03-11', 40, 70), {
    hrv30dAvg: 54.5,
    rhr30dAvg: 59.5,
  });
});

test('assessReadiness produces optimal tier for strong metrics and recovery tier for fatigued metrics', () => {
  const optimal = assessReadiness({
    date: '2026-04-06',
    hrvMs: 65,
    hrv30dAvg: 55,
    rhrBpm: 52,
    rhr30dAvg: 56,
    sleepHours: 8.0,
  });
  assert.equal(optimal.tier, 'optimal');
  assert.ok(optimal.score >= 85);

  const recovery = assessReadiness({
    date: '2026-04-06',
    hrvMs: 25,
    hrv30dAvg: 60,
    rhrBpm: 72,
    rhr30dAvg: 55,
    sleepHours: 4.5,
  });
  assert.equal(recovery.tier, 'recovery');
  assert.ok(recovery.score < 40);
});

test('parseAndValidateFirebaseClaims enforces project, issuer, expiry, and verified email', () => {
  const nowSec = 1_800_000_000;
  const projectId = 'gen-lang-client-test';

  const valid = parseAndValidateFirebaseClaims(
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      exp: nowSec + 3600,
      iat: nowSec - 60,
      email: 'athlete@example.com',
      email_verified: true,
    },
    projectId,
    nowSec
  );
  assert.deepEqual(valid, {
    uid: 'user-uid-123',
    email: 'athlete@example.com',
    emailVerified: true,
  });

  // Wrong audience
  assert.equal(
    parseAndValidateFirebaseClaims(
      {
        aud: 'other-project',
        iss: `https://securetoken.google.com/${projectId}`,
        sub: 'user-uid-123',
        exp: nowSec + 3600,
        iat: nowSec - 60,
        email_verified: true,
      },
      projectId,
      nowSec
    ),
    null
  );

  // Expired token
  assert.equal(
    parseAndValidateFirebaseClaims(
      {
        aud: projectId,
        iss: `https://securetoken.google.com/${projectId}`,
        sub: 'user-uid-123',
        exp: nowSec - 10,
        iat: nowSec - 3600,
        email_verified: true,
      },
      projectId,
      nowSec
    ),
    null
  );

  // Unverified email
  assert.equal(
    parseAndValidateFirebaseClaims(
      {
        aud: projectId,
        iss: `https://securetoken.google.com/${projectId}`,
        sub: 'user-uid-123',
        exp: nowSec + 3600,
        iat: nowSec - 60,
        email: 'unverified@example.com',
        email_verified: false,
      },
      projectId,
      nowSec
    ),
    null
  );
});

test('verifyJwtSignatureWithCert validates RS256 signatures and rejects tampering', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-kid' })).toString(
    'base64url'
  );
  const payloadB64 = Buffer.from(JSON.stringify({ sub: 'uid-1', aud: 'proj-1' })).toString(
    'base64url'
  );
  const signingInput = `${headerB64}.${payloadB64}`;

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const sigB64Url = signer.sign(privateKey).toString('base64url');

  assert.equal(verifyJwtSignatureWithCert(signingInput, sigB64Url, publicKey), true);
  assert.equal(verifyJwtSignatureWithCert(`${headerB64}.tampered`, sigB64Url, publicKey), false);
  assert.equal(verifyJwtSignatureWithCert(signingInput, 'invalid-sig', publicKey), false);
});

test('issuePersonalWatchToken and verifyPersonalWatchToken isolate UIDs and reject tampering', () => {
  const signingKey = 'super-secret-server-signing-key-2026';
  const tokenUserA = issuePersonalWatchToken('uid_user_alpha_123', signingKey);
  const tokenUserB = issuePersonalWatchToken('uid_user_beta_456', signingKey);

  assert.notEqual(tokenUserA, tokenUserB);
  assert.equal(verifyPersonalWatchToken(tokenUserA, signingKey)?.uid, 'uid_user_alpha_123');
  assert.equal(verifyPersonalWatchToken(tokenUserB, signingKey)?.uid, 'uid_user_beta_456');

  // Tampered UID must be rejected
  const tamperedUid = tokenUserA.replace('uid_user_alpha_123', 'uid_user_beta_456');
  assert.equal(verifyPersonalWatchToken(tamperedUid, signingKey), null);

  // Wrong server signing key must be rejected
  assert.equal(verifyPersonalWatchToken(tokenUserA, 'wrong-server-key-999'), null);

  // Malformed token must be rejected
  assert.equal(verifyPersonalWatchToken('not-a-valid-token', signingKey), null);
});

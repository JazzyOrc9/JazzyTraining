import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import {
  REMIX_STYLES,
  validateAndNormalizeRemixResponse,
  type RemixStyleId,
} from './src/utils/workoutRemix.ts';
import type { ExerciseBlock } from './src/data/workoutPlan.ts';
import {
  verifyFirebaseIdToken,
  type VerifiedFirebaseUser,
} from './src/utils/verifyFirebaseToken.ts';
import {
  issuePersonalWatchToken,
  verifyPersonalWatchToken,
} from './src/utils/watchToken.ts';
import {
  isQuotaExceededError,
  parseQuotaRetryMs,
} from './src/utils/speechFormatter.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();
const OWNER_EMAIL = 'jazzy.nidam@gmail.com';

function loadFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        return parsed.projectId.trim();
      }
    }
  } catch {
    // Non-fatal
  }
  return (process.env.FIREBASE_PROJECT_ID || '').trim();
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

let geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return geminiClient;
}

// Dedicated v1beta client for Gemini 3.8 TTS models (required by speech_config / speech_metadata)
let audioAiClient: GoogleGenAI | null = null;
function getAudioAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!audioAiClient) {
    audioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return audioAiClient;
}

const ALLOWED_TTS_VOICES = new Set(['Kore', 'Fenrir', 'Zephyr', 'Puck']);
const TTS_CACHE_MAX_ENTRIES = 180;
const ttsWavCache = new Map<string, Buffer>();
const inflightTtsGenerations = new Map<string, Promise<Buffer | null>>();
let ttsQuotaCooldownUntil = 0;

function getCachedTtsWav(cacheKey: string): Buffer | null {
  const hit = ttsWavCache.get(cacheKey);
  if (!hit) return null;
  // Refresh LRU order
  ttsWavCache.delete(cacheKey);
  ttsWavCache.set(cacheKey, hit);
  return hit;
}

function setCachedTtsWav(cacheKey: string, wav: Buffer): void {
  if (ttsWavCache.has(cacheKey)) {
    ttsWavCache.delete(cacheKey);
  } else if (ttsWavCache.size >= TTS_CACHE_MAX_ENTRIES) {
    const oldestKey = ttsWavCache.keys().next().value;
    if (oldestKey) ttsWavCache.delete(oldestKey);
  }
  ttsWavCache.set(cacheKey, wav);
}

interface BiometricRecord {
  date: string;
  hrvMs: number;
  hrv30dAvg: number;
  rhrBpm: number;
  rhr30dAvg: number;
  sleepHours: number;
  source?: 'apple_watch';
}

interface UserWatchBucket {
  uid: string;
  email: string | null;
  secretSalt: string | null;
  secretHash: Buffer | null;
  recordsByDate: Map<string, BiometricRecord>;
  lastSyncedAt: string | null;
}

// Strictly per-user Apple Watch inbox buckets (synced into each user's Firestore on read)
const userWatchBuckets = new Map<string, UserWatchBucket>();
// Owner-only fallback bucket when APPLE_HEALTH_SYNC_SECRET env var is set before owner signs in
const envOwnerRecordsByDate = new Map<string, BiometricRecord>();
let envOwnerLastSyncedAt: string | null = null;

// Sliding-window rate limiter keyed by IP or UID
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxRequests: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) {
    return false;
  }
  entry.count += 1;
  return true;
}

function getEnvSecret(): string {
  return (process.env.APPLE_HEALTH_SYNC_SECRET || '').trim();
}

function getWatchSigningKey(): string {
  const secret = (process.env.APPLE_HEALTH_SYNC_SECRET || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const base = secret || geminiKey;
  if (!base) return '';
  return crypto.createHash('sha256').update(`jazzy-watch-signing:${base}`).digest('hex');
}

function isOwnerEmail(email: string | null): boolean {
  return Boolean(email && email.toLowerCase() === OWNER_EMAIL);
}

function getOrCreateUserBucketByUid(uid: string, email: string | null = null): UserWatchBucket {
  let bucket = userWatchBuckets.get(uid);
  if (!bucket) {
    bucket = {
      uid,
      email,
      secretSalt: null,
      secretHash: null,
      recordsByDate: new Map(),
      lastSyncedAt: null,
    };
    userWatchBuckets.set(uid, bucket);
  } else if (email && !bucket.email) {
    bucket.email = email;
  }
  return bucket;
}

function getOrCreateUserBucket(user: VerifiedFirebaseUser): UserWatchBucket {
  const bucket = getOrCreateUserBucketByUid(user.uid, user.email);
  // If this is the app owner and env secret records arrived earlier, merge them into owner's bucket
  if (isOwnerEmail(user.email) && envOwnerRecordsByDate.size > 0) {
    for (const [date, rec] of envOwnerRecordsByDate.entries()) {
      if (!bucket.recordsByDate.has(date)) {
        bucket.recordsByDate.set(date, rec);
      }
    }
    if (envOwnerLastSyncedAt && (!bucket.lastSyncedAt || envOwnerLastSyncedAt > bucket.lastSyncedAt)) {
      bucket.lastSyncedAt = envOwnerLastSyncedAt;
    }
  }
  return bucket;
}

function getSortedRecords(map: Map<string, BiometricRecord>): BiometricRecord[] {
  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function computeRolling30dAverages(
  map: Map<string, BiometricRecord>,
  targetDate: string
): { hrvAvg: number | null; rhrAvg: number | null } {
  const all = getSortedRecords(map).filter((r) => r.date <= targetDate);
  if (all.length === 0) return { hrvAvg: null, rhrAvg: null };

  const recent = all.slice(-30);
  if (recent.length < 7) {
    const latestBaseline = recent[recent.length - 1];
    return {
      hrvAvg: latestBaseline.hrv30dAvg,
      rhrAvg: latestBaseline.rhr30dAvg,
    };
  }

  const hrvAvg =
    Math.round((recent.reduce((acc, r) => acc + r.hrvMs, 0) / recent.length) * 10) / 10;
  const rhrAvg =
    Math.round((recent.reduce((acc, r) => acc + r.rhrBpm, 0) / recent.length) * 10) / 10;
  return { hrvAvg, rhrAvg };
}

function extractBearerToken(req: Request): string {
  const authHeader = req.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  return '';
}

async function authenticateFirebaseRequest(req: Request): Promise<VerifiedFirebaseUser | null> {
  const token = extractBearerToken(req);
  if (!token || !FIREBASE_PROJECT_ID) return null;
  try {
    return await verifyFirebaseIdToken(token, FIREBASE_PROJECT_ID);
  } catch {
    return null;
  }
}

function verifySecretForWebhook(candidate: string): {
  type: 'user' | 'env_owner';
  bucket?: UserWatchBucket;
} | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  // 1) Check env secret (reserved for owner account)
  const envSecret = getEnvSecret();
  if (envSecret.length > 0) {
    const a = Buffer.from(trimmed, 'utf8');
    const b = Buffer.from(envSecret, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      for (const bucket of userWatchBuckets.values()) {
        if (isOwnerEmail(bucket.email)) {
          return { type: 'user', bucket };
        }
      }
      return { type: 'env_owner' };
    }
  }

  // 1.5) Check restart-safe HMAC-signed per-user watch token (jt1.<uid>.<nonce>.<sig>)
  const signingKey = getWatchSigningKey();
  if (signingKey && trimmed.startsWith('jt1.')) {
    const verified = verifyPersonalWatchToken(trimmed, signingKey);
    if (verified) {
      const bucket = getOrCreateUserBucketByUid(verified.uid);
      return { type: 'user', bucket };
    }
  }

  // 2) Check per-user claimed custom sync keys (scrypt + constant-time comparison)
  for (const bucket of userWatchBuckets.values()) {
    if (!bucket.secretHash || !bucket.secretSalt) continue;
    const derived = crypto.scryptSync(trimmed, bucket.secretSalt, 32);
    if (
      derived.length === bucket.secretHash.length &&
      crypto.timingSafeEqual(derived, bucket.secretHash)
    ) {
      return { type: 'user', bucket };
    }
  }

  return null;
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const trimmed = val.trim().replace(',', '.');
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function normalizeIsoDate(raw: unknown): string {
  if (typeof raw === 'string') {
    const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (match?.[1]) return match[1];
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface ParsedWatchInput {
  date: string;
  hrvMs: number;
  rhrBpm: number;
  sleepHours: number;
  hrv30dAvg?: number;
  rhr30dAvg?: number;
}

/**
 * Supports BOTH:
 * 1) Direct Apple Shortcuts JSON: { date?, hrv_ms, rhr_bpm, sleep_hours, hrv_30d_avg?, rhr_30d_avg? }
 * 2) Health Auto Export JSON: { data: { metrics: [...] } }
 */
function parseAppleHealthPayload(body: unknown): ParsedWatchInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const obj = body as Record<string, unknown>;

  // Format 1: Direct Apple Shortcuts flat JSON
  const directHrv = toFiniteNumber(obj.hrv_ms ?? obj.hrvMs ?? obj.hrv);
  const directRhr = toFiniteNumber(obj.rhr_bpm ?? obj.rhrBpm ?? obj.rhr);
  const directSleep = toFiniteNumber(obj.sleep_hours ?? obj.sleepHours ?? obj.sleep);

  if (directHrv !== null && directRhr !== null && directSleep !== null) {
    const directHrvAvg = toFiniteNumber(obj.hrv_30d_avg ?? obj.HRV_30d_avg);
    const directRhrAvg = toFiniteNumber(obj.rhr_30d_avg ?? obj.RHR_30d_avg);
    return {
      date: normalizeIsoDate(obj.date),
      hrvMs: directHrv,
      rhrBpm: directRhr,
      sleepHours: directSleep,
      hrv30dAvg: directHrvAvg ?? undefined,
      rhr30dAvg: directRhrAvg ?? undefined,
    };
  }

  // Format 2: Health Auto Export app JSON
  const dataObj = obj.data;
  if (dataObj && typeof dataObj === 'object' && !Array.isArray(dataObj)) {
    const metrics = (dataObj as Record<string, unknown>).metrics;
    if (Array.isArray(metrics)) {
      let hrvMs: number | null = null;
      let rhrBpm: number | null = null;
      let sleepHours: number | null = null;
      let sampleDate: unknown = null;

      for (const m of metrics) {
        if (!m || typeof m !== 'object') continue;
        const metric = m as Record<string, unknown>;
        const name = String(metric.name ?? '').toLowerCase();
        const points = Array.isArray(metric.data) ? metric.data : [];
        const latest = points[points.length - 1] as Record<string, unknown> | undefined;
        if (!latest) continue;

        if (!sampleDate && latest.date) sampleDate = latest.date;

        if (name.includes('heart_rate_variability') || name === 'hrv') {
          hrvMs = toFiniteNumber(latest.qty ?? latest.value ?? latest.Avg);
        } else if (name.includes('resting_heart_rate') || name === 'rhr') {
          rhrBpm = toFiniteNumber(latest.qty ?? latest.value ?? latest.Avg);
        } else if (name.includes('sleep')) {
          const rawSleep = toFiniteNumber(
            latest.asleep ?? latest.totalSleep ?? latest.qty ?? latest.value
          );
          if (rawSleep !== null) {
            sleepHours = rawSleep > 24 ? rawSleep / 60 : rawSleep;
          }
        }
      }

      if (hrvMs !== null && rhrBpm !== null && sleepHours !== null) {
        return {
          date: normalizeIsoDate(sampleDate),
          hrvMs,
          rhrBpm,
          sleepHours,
        };
      }
    }
  }

  return null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  function resolvePublicOrigin(req: Request): string {
    const forwardedHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    const isLocalHost =
      !forwardedHost ||
      forwardedHost.startsWith('localhost') ||
      forwardedHost.startsWith('127.0.0.1') ||
      forwardedHost.startsWith('0.0.0.0');
    if (!isLocalHost) {
      const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
      return `${proto}://${forwardedHost}`.replace(/\/$/, '');
    }
    const envOrigin = (process.env.APP_URL || '').trim().replace(/\/$/, '');
    if (envOrigin) return envOrigin;
    return `${req.protocol}://${forwardedHost || `localhost:${PORT}`}`;
  }

  // Per-user Apple Watch status endpoint (never exposes secrets or other users' data)
  app.get('/api/apple-health/status', async (req: Request, res: Response) => {
    const endpointUrl = `${resolvePublicOrigin(req)}/api/apple-health`;

    const user = await authenticateFirebaseRequest(req);
    if (!user) {
      res.json({
        authenticated: false,
        configured: false,
        source: 'none',
        endpointUrl,
        recordCount: 0,
        lastSyncedAt: null,
        supportsPersistentToken: Boolean(getWatchSigningKey()),
      });
      return;
    }

    const bucket = getOrCreateUserBucket(user);
    const hasEnvOwnerKey = isOwnerEmail(user.email) && getEnvSecret().length > 0;
    const hasPersonalKey = Boolean(bucket.secretHash && bucket.secretSalt);
    const supportsPersistentToken = Boolean(getWatchSigningKey());
    const source = hasPersonalKey
      ? 'personal'
      : hasEnvOwnerKey
        ? 'env'
        : supportsPersistentToken
          ? 'signed_token'
          : 'none';

    res.json({
      authenticated: true,
      configured: hasPersonalKey || hasEnvOwnerKey,
      source,
      endpointUrl,
      recordCount: bucket.recordsByDate.size,
      lastSyncedAt: bucket.lastSyncedAt,
      supportsPersistentToken,
    });
  });

  // Issue a restart-safe personal signed Apple Watch token for any signed-in user
  app.post('/api/apple-health/generate-token', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`watch-token:${ip}`, 15, 60_000)) {
      res.status(429).json({ error: 'יותר מדי ניסיונות. נסה שוב בעוד דקה.' });
      return;
    }

    const user = await authenticateFirebaseRequest(req);
    if (!user) {
      res.status(401).json({
        error: 'יש להתחבר עם חשבון Google כדי להנפיק מפתח סנכרון אישי לשעון.',
      });
      return;
    }

    const signingKey = getWatchSigningKey();
    if (!signingKey) {
      res.status(503).json({
        error: 'השרת לא מוגדר להנפקת מפתח חתום כרגע. ניתן להגדיר מפתח ידני למטה.',
      });
      return;
    }

    const token = issuePersonalWatchToken(user.uid, signingKey);
    getOrCreateUserBucket(user);

    res.status(201).json({
      ok: true,
      token,
      endpointUrl: `${resolvePublicOrigin(req)}/api/apple-health`,
    });
  });

  // Per-user Apple Watch sync key setup / rotation (requires verified Google sign-in)
  app.post('/api/apple-health/setup-secret', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`watch-setup:${ip}`, 15, 60_000)) {
      res.status(429).json({ error: 'יותר מדי ניסיונות. נסה שוב בעוד דקה.' });
      return;
    }

    const user = await authenticateFirebaseRequest(req);
    if (!user) {
      res.status(401).json({
        error: 'יש להתחבר עם חשבון Google כדי להגדיר מפתח סנכרון אישי לשעון.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawSecret = typeof body?.secret === 'string' ? body.secret.trim() : '';

    if (rawSecret.length < 10 || rawSecret.length > 128) {
      res.status(400).json({
        error: 'מפתח הסנכרון האישי חייב להכיל בין 10 ל-128 תווים.',
      });
      return;
    }

    // Ensure key isn't colliding with another user's sync key
    const existingMatch = verifySecretForWebhook(rawSecret);
    if (existingMatch && existingMatch.bucket && existingMatch.bucket.uid !== user.uid) {
      res.status(409).json({
        error: 'בחר מפתח סנכרון ייחודי יותר (רצוי שילוב אותיות ומספרים).',
      });
      return;
    }

    const bucket = getOrCreateUserBucket(user);
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(rawSecret, salt, 32);
    bucket.secretSalt = salt;
    bucket.secretHash = hash;

    res.status(201).json({
      ok: true,
      source: 'personal',
    });
  });

  // Read ONLY the signed-in user's Apple Watch inbox records
  app.get('/api/apple-health', async (req: Request, res: Response) => {
    const user = await authenticateFirebaseRequest(req);
    if (!user) {
      res.status(401).json({
        error: 'יש להתחבר עם חשבון Google כדי למשוך נתוני Apple Watch.',
      });
      return;
    }

    const bucket = getOrCreateUserBucket(user);
    const hasKey =
      Boolean(bucket.secretHash && bucket.secretSalt) ||
      (isOwnerEmail(user.email) && getEnvSecret().length > 0);

    res.json({
      configured: hasKey,
      records: getSortedRecords(bucket.recordsByDate),
      lastSyncedAt: bucket.lastSyncedAt,
    });
  });

  // Protected webhook endpoint for each user's iPhone Apple Shortcuts / Health Auto Export
  app.post('/api/apple-health', (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`watch-push:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'יותר מדי בקשות. נסה שוב בעוד דקה.' });
      return;
    }

    const bearerToken = extractBearerToken(req);
    const headerKey = (req.get('x-sync-key') || '').trim();
    const providedKey = bearerToken || headerKey;

    const matched = verifySecretForWebhook(providedKey);
    if (!matched) {
      res.status(401).json({ error: 'מפתח סנכרון חסר או שגוי.' });
      return;
    }

    const parsed = parseAppleHealthPayload(req.body);
    if (!parsed) {
      res.status(400).json({
        error:
          'מבנה נתונים לא תקין. נדרשים השדות המספריים: hrv_ms, rhr_bpm, sleep_hours (אופציונלי: date).',
      });
      return;
    }

    if (
      parsed.hrvMs < 5 ||
      parsed.hrvMs > 300 ||
      parsed.rhrBpm < 25 ||
      parsed.rhrBpm > 180 ||
      parsed.sleepHours < 0 ||
      parsed.sleepHours > 24
    ) {
      res.status(400).json({
        error: 'ערכים פיזיולוגיים מחוץ לטווח התקין (HRV 5-300, RHR 25-180, Sleep 0-24).',
      });
      return;
    }

    const targetMap = matched.bucket ? matched.bucket.recordsByDate : envOwnerRecordsByDate;
    const baselines = computeRolling30dAverages(targetMap, parsed.date);
    const savedRecord: BiometricRecord = {
      date: parsed.date,
      hrvMs: Math.round(parsed.hrvMs * 100) / 100,
      hrv30dAvg: parsed.hrv30dAvg ?? baselines.hrvAvg ?? parsed.hrvMs,
      rhrBpm: Math.round(parsed.rhrBpm * 10) / 10,
      rhr30dAvg: parsed.rhr30dAvg ?? baselines.rhrAvg ?? parsed.rhrBpm,
      sleepHours: Math.round(parsed.sleepHours * 100) / 100,
      source: 'apple_watch',
    };

    const syncedAt = new Date().toISOString();
    targetMap.set(savedRecord.date, savedRecord);
    if (matched.bucket) {
      matched.bucket.lastSyncedAt = syncedAt;
    } else {
      envOwnerLastSyncedAt = syncedAt;
    }

    res.status(200).json({
      ok: true,
      record: savedRecord,
      lastSyncedAt: syncedAt,
    });
  });

  // Protected AI Workout Remix endpoint (requires verified Firebase Google sign-in + per-user rate limit)
  app.post('/api/workouts/remix', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`remix-ip:${ip}`, 20, 60_000)) {
      res.status(429).json({ error: 'יותר מדי בקשות רמיקס בדקה האחרונה. נסה שוב בעוד רגע.' });
      return;
    }

    const user = await authenticateFirebaseRequest(req);
    if (!user) {
      res.status(401).json({
        error: 'יש להתחבר עם חשבון Google כדי ליצור רמיקס חכם ולשמור אותו בספרייה שלך.',
      });
      return;
    }

    // Per-user quota protection (12 remixes per 15 minutes per account)
    if (!checkRateLimit(`remix-user:${user.uid}`, 12, 15 * 60_000)) {
      res.status(429).json({
        error: 'הגעת למכסת הרמיקסים הזמנית (12 ברבע שעה). נסה שוב בעוד מספר דקות.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'שירות יצירת הרמיקסים לא זמין כרגע (חסר GEMINI_API_KEY בשרת).',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const sourceTitle =
      typeof body?.workoutTitle === 'string' ? body.workoutTitle.trim().slice(0, 160) : '';
    const categoryId =
      typeof body?.categoryId === 'string' ? body.categoryId.trim().slice(0, 40) : '';
    const categoryName =
      typeof body?.categoryName === 'string' ? body.categoryName.trim().slice(0, 80) : '';
    const nextWorkoutNumber =
      typeof body?.nextWorkoutNumber === 'number' && Number.isFinite(body.nextWorkoutNumber)
        ? Math.max(2, Math.min(99, Math.round(body.nextWorkoutNumber)))
        : 2;
    const styleId = (typeof body?.styleId === 'string' ? body.styleId : 'same_spirit') as RemixStyleId;
    const customNote =
      typeof body?.customNote === 'string' ? body.customNote.trim().slice(0, 200) : '';
    const excludeExercises = Array.isArray(body?.excludeExercises)
      ? body.excludeExercises
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 30)
          .map((x) => x.trim().slice(0, 120))
      : [];

    const rawExercises = Array.isArray(body?.exercises) ? body.exercises : [];
    const sourceBlocks: ExerciseBlock[] = [];
    for (let i = 0; i < Math.min(rawExercises.length, 20); i++) {
      const item = rawExercises[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const ex = item as Record<string, unknown>;
      const exerciseName =
        typeof ex.exerciseName === 'string' ? ex.exerciseName.trim().slice(0, 120) : '';
      if (!exerciseName) continue;
      sourceBlocks.push({
        exerciseIndex: sourceBlocks.length + 1,
        exerciseName,
        sets: Math.max(1, Math.min(10, Math.round(Number(ex.sets) || 3))),
        reps: Math.max(1, Math.min(100, Math.round(Number(ex.reps) || 10))),
        restAfter: Math.max(10, Math.min(240, Math.round(Number(ex.restAfter) || 60))),
        lastSetRestAfter:
          typeof ex.lastSetRestAfter === 'number' && Number.isFinite(ex.lastSetRestAfter)
            ? Math.max(10, Math.min(240, Math.round(ex.lastSetRestAfter)))
            : undefined,
        unilateral: Boolean(ex.unilateral),
        sideType: ex.sideType === 'arm' ? 'arm' : ex.unilateral ? 'leg' : undefined,
        isCore: Boolean(ex.isCore) || undefined,
      });
    }

    if (!sourceTitle || sourceBlocks.length === 0) {
      res.status(400).json({ error: 'חסרים פרטי אימון מקורי ליצירת רמיקס.' });
      return;
    }

    const styleOption =
      REMIX_STYLES.find((s) => s.id === styleId) ?? REMIX_STYLES[0];

    const categorySpiritMap: Record<string, string> = {
      lower:
        'Lower-body strength & hypertrophy: squat/hinge compounds, unilateral leg control, glutes/hamstrings/calves, finishing with a dedicated hip/anti-rotation core exercise (e.g., Pallof Press, Copenhagen Plank, Hanging Knee Raises, Weighted Dead Bug).',
      upper:
        'Upper-body strength & hypertrophy: balanced horizontal & vertical push/pull, unilateral row/press, shoulder health & arms, finishing with a dedicated anti-extension / shoulder-bracing core exercise (e.g., Ab Wheel Rollout, Hanging Leg Raises, RKC Plank, Body Saw, Cable Crunch).',
      full_body:
        'Full-body athletic strength: balanced lower + push + pull + hinge + dynamic compound, finishing with an athletic integrated core exercise (e.g., Bear Crawl Shoulder Taps, Bird-Dog Row, Suitcase Carry, Side Plank Reach-Through, Turkish Sit-Up).',
      crossfit:
        'CrossFit WOD metabolic conditioning: authentic functional CrossFit movements (e.g., Clean & Jerk, Dumbbell Devil Press, Kettlebell Clean, Walking Lunges, Push Press, Box Step-Overs, Medicine Ball Slams, Air Squats), finishing with a high-output gymnastic/WOD core exercise (e.g., Toes-to-Bar, Hollow Rocks, V-Ups, AbMat Sit-Ups, Hanging Knee-to-Elbows).',
    };
    const categorySpirit =
      categorySpiritMap[categoryId] ??
      'Preserve the exact training discipline, target muscles, and conditioning spirit of the category.';

    const isKettlebellOnlySource =
      /kettlebell|קטלבל/i.test(sourceTitle) ||
      (sourceBlocks.length > 0 && sourceBlocks.every((b) => /kettlebell/i.test(b.exerciseName)));

    const systemInstruction = [
      'You are an elite strength & conditioning coach for a Hebrew fitness app called Jazzy Training.',
      'Your task is to REMIX an existing workout into a fresh variation with DIFFERENT exercises while strictly preserving the exact same training spirit, movement patterns, target muscle groups, exercise count, unilateral/bilateral balance, set counts, rep ranges, and rest rhythm.',
      'Rules:',
      '1. Return the EXACT same number of exercises in the same logical training order.',
      '2. Every exerciseName MUST be genuinely different from the original exercise and from any excluded exercises, while targeting the same primary movement pattern / muscle group.',
      '3. Use clear, well-known standard English gym/CrossFit exercise names (just like the source workout) so they read naturally on screen and via voice coach.',
      `4. Write title, remixRationale, and each swapReason in natural, concise Hebrew. Title format should start with "אימון ${nextWorkoutNumber} — " followed by a short 2–4 word Hebrew variation theme (do NOT repeat "אימון 1").`,
      '5. Keep sets, reps, restAfter, unilateral, and sideType closely aligned with each corresponding source exercise so the workout feels unmistakably in the same spirit.',
      '6. STRICTLY NO duplicate or near-duplicate exercises inside the same workout — every single one of the exercises in the returned array must be a completely distinct movement.',
      '7. Preserve the dedicated core exercise slot (where source has isCore: true, always the final exercise): replace it with a DIFFERENT dedicated core exercise that fits the exact spirit of this category, and set isCore: true on it (and false on non-core exercises).',
      '8. NEVER include slider / gliding-disc exercises or stability-ball hamstring curls (no sliders, gliding discs, or stability balls). Use standard gym or home equipment (barbell, dumbbell, kettlebell, cables, machines, or bodyweight).',
      isKettlebellOnlySource
        ? '9. STRICT KETTLEBELL-ONLY EQUIPMENT RULE: Every single returned exercise MUST use ONLY kettlebells (one or two kettlebells in different weights as needed — include "Kettlebell" in each exercise name). Do NOT include barbells, dumbbells, pull-up bars, benches, cables, or machines.'
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const promptLines = [
      `Source workout title: ${sourceTitle}`,
      `Category: ${categoryName || 'אימון כוח'} (${categorySpirit})`,
      `Target new workout slot in category: #${nextWorkoutNumber}`,
      `Remix direction: ${styleOption.label} — ${styleOption.promptGuidance}`,
      customNote ? `User preference note: ${customNote}` : '',
      excludeExercises.length > 0
        ? `Avoid repeating these previously used exercises: ${excludeExercises.join(', ')}`
        : '',
      'Source exercises (in exact order):',
      JSON.stringify(sourceBlocks, null, 2),
      'Generate the remixed workout JSON matching the schema.',
    ].filter(Boolean);

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: promptLines.join('\n\n'),
        store: false,
        generation_config: {
          thinking_level: 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: {
                type: 'string',
                description: `Short Hebrew title starting with "אימון ${nextWorkoutNumber} — " (e.g., "אימון ${nextWorkoutNumber} — קרוספיט כוח מתפרץ").`,
              },
              remixRationale: {
                type: 'string',
                description: 'One concise Hebrew sentence explaining how the remix preserves the spirit of the original workout.',
              },
              exercises: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    exerciseName: {
                      type: 'string',
                      description: 'New replacement exercise name (distinct from original).',
                    },
                    originalExerciseName: {
                      type: 'string',
                      description: 'The corresponding original exercise name being replaced.',
                    },
                    swapReason: {
                      type: 'string',
                      description: 'Brief 3-7 word Hebrew note on why this variation matches the original movement pattern.',
                    },
                    sets: { type: 'integer' },
                    reps: { type: 'integer' },
                    restAfter: { type: 'integer' },
                    unilateral: { type: 'boolean' },
                    sideType: {
                      type: 'string',
                      enum: ['leg', 'arm'],
                    },
                    isCore: {
                      type: 'boolean',
                      description: 'True if this exercise is the dedicated core exercise matching the workout spirit.',
                    },
                  },
                  required: [
                    'exerciseName',
                    'originalExerciseName',
                    'swapReason',
                    'sets',
                    'reps',
                    'restAfter',
                    'unilateral',
                  ],
                },
              },
            },
            required: ['title', 'remixRationale', 'exercises'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'לא התקבלה תשובה תקינה ממנוע הרמיקס. נסה שוב.' });
        return;
      }

      const parsedJson = JSON.parse(rawText) as unknown;
      const normalized = validateAndNormalizeRemixResponse(parsedJson, sourceBlocks);
      if (!normalized) {
        res.status(502).json({ error: 'מבנה הרמיקס שהתקבל לא היה תקין. נסה שוב.' });
        return;
      }

      res.status(200).json({
        ok: true,
        remix: normalized,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('Remix generation error:', message);
      res.status(502).json({
        error: 'אירעה שגיאה ביצירת הרמיקס מול השרת. נסה שוב בעוד רגע.',
      });
    }
  });

  // Lightweight status endpoint (zero Gemini calls) so clients can sync quota cooldown synchronously before clicks
  app.get('/api/tts/status', (_req: Request, res: Response) => {
    const audioAi = getAudioAiClient();
    const now = Date.now();
    const quotaLimited = now < ttsQuotaCooldownUntil;
    const retryAfterSec = quotaLimited
      ? Math.max(60, Math.ceil((ttsQuotaCooldownUntil - now) / 1000))
      : 0;
    res.status(200).json({
      available: Boolean(audioAi) && !quotaLimited,
      quotaLimited,
      retryAfterSec,
    });
  });

  // Natural Hebrew AI Voice Coach TTS endpoint (Gemini 3.8 Flash Lite TTS with in-memory WAV cache)
  app.post('/api/tts', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`tts-ip:${ip}`, 120, 60_000)) {
      res.status(429).json({ error: 'יותר מדי בקשות קריינות בדקה האחרונה.' });
      return;
    }

    const audioAi = getAudioAiClient();
    if (!audioAi) {
      res.status(503).json({ error: 'שירות הקול הטבעי אינו זמין כרגע.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawText = typeof body?.text === 'string' ? body.text.trim() : '';
    const requestedVoice =
      typeof body?.voice === 'string' && ALLOWED_TTS_VOICES.has(body.voice)
        ? body.voice
        : 'Kore';

    if (!rawText || rawText.length > 320) {
      res.status(400).json({ error: 'טקסט לקריינות חייב להיות בין 1 ל-320 תווים.' });
      return;
    }

    const cacheKey = `${requestedVoice}:${rawText}`;
    const cached = getCachedTtsWav(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.setHeader('X-TTS-Cache', 'HIT');
      res.status(200).send(cached);
      return;
    }

    if (Date.now() < ttsQuotaCooldownUntil) {
      const retrySec = Math.max(60, Math.ceil((ttsQuotaCooldownUntil - Date.now()) / 1000));
      res.setHeader('X-TTS-Fallback', 'quota');
      res.setHeader('X-TTS-Retry-After-Sec', String(retrySec));
      res.status(204).end();
      return;
    }

    const isShortCount = /^\d{1,2}$/.test(rawText);
    const stylePrompt = isShortCount
      ? 'Crisp, upbeat Israeli Hebrew fitness coach counting a single rep clearly and concisely'
      : 'Natural, warm, energetic Israeli Hebrew personal fitness coach; clear Hebrew diction, authentic pacing, encouraging tone';

    let generationPromise = inflightTtsGenerations.get(cacheKey);
    if (!generationPromise) {
      generationPromise = (async (): Promise<Buffer | null> => {
        try {
          const interaction = await audioAi.interactions.create({
            model: 'gemini-3.8-flash-lite-tts',
            input: [
              {
                type: 'text',
                text: rawText,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: stylePrompt,
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [
                {
                  language: 'he-IL',
                  voice: requestedVoice,
                },
              ],
            },
            store: false,
          });

          const audio = interaction.output_audio;
          if (!audio?.data) return null;
          const wavBuffer = Buffer.from(audio.data, 'base64');
          setCachedTtsWav(cacheKey, wavBuffer);
          return wavBuffer;
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Unknown error';
          if (isQuotaExceededError(message)) {
            const cooldownMs = parseQuotaRetryMs(message);
            const wasInCooldown = Date.now() < ttsQuotaCooldownUntil;
            ttsQuotaCooldownUntil = Date.now() + cooldownMs;
            if (!wasInCooldown) {
              console.warn(
                `Gemini TTS daily quota reached; pausing AI TTS calls for ${Math.round(cooldownMs / 60_000)}m and using local voice fallback.`
              );
            }
          } else {
            console.warn('TTS temporarily unavailable, falling back to local voice:', message);
          }
          return null;
        } finally {
          inflightTtsGenerations.delete(cacheKey);
        }
      })();
      inflightTtsGenerations.set(cacheKey, generationPromise);
    }

    const wavBuffer = await generationPromise;
    if (!wavBuffer) {
      const isQuota = Date.now() < ttsQuotaCooldownUntil;
      res.setHeader('X-TTS-Fallback', isQuota ? 'quota' : 'unavailable');
      if (isQuota) {
        const retrySec = Math.max(60, Math.ceil((ttsQuotaCooldownUntil - Date.now()) / 1000));
        res.setHeader('X-TTS-Retry-After-Sec', String(retrySec));
      }
      res.status(204).end();
      return;
    }

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-TTS-Cache', 'MISS');
    res.status(200).send(wavBuffer);
  });

  const httpServer = http.createServer(app);

  // Mount Vite middleware in development, or serve static dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: { server: httpServer },
        ws: { server: httpServer },
        hmr: false,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { ExerciseBlock, WorkoutCategoryId, WorkoutProgram } from '../data/workoutPlan';
import {
  mergeBiometricRecords,
  normalizeIsoDateString,
  type BiometricRecord,
  type BiometricSource,
} from '../utils/readiness';
import {
  buildSubtitleFromSets,
  expandExerciseBlocksToSets,
  sanitizeDocumentId,
  summarizeWorkoutToBlocks,
} from '../utils/workoutRemix';
import { sortSessionsNewestFirst, type WorkoutSessionRecord } from '../utils/workoutHistory';
import {
  normalizeExerciseWeightKey,
  roundWeightKg,
  type ExerciseWeightRecord,
} from '../utils/exerciseWeights';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const LOCAL_HISTORY_KEY = 'jazzy_training_workout_history_v1';
const LOCAL_REMIXES_KEY = 'jazzy_training_workout_remixes_v1';
const LOCAL_BIOMETRICS_KEY = 'jazzy_training_biometrics_v1';
const LOCAL_READINESS_SETTINGS_KEY = 'jazzy_training_readiness_settings_v1';
const LOCAL_EXERCISE_WEIGHTS_KEY = 'jazzy_training_exercise_weights_v1';
const LOCAL_OWNER_UID_KEY = 'jazzy_training_local_owner_uid_v1';

export function getLocalOwnerUid(): string | null {
  try {
    const val = localStorage.getItem(LOCAL_OWNER_UID_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setLocalOwnerUid(uid: string | null): void {
  try {
    if (uid && uid.trim()) {
      localStorage.setItem(LOCAL_OWNER_UID_KEY, uid.trim());
    } else {
      localStorage.removeItem(LOCAL_OWNER_UID_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearAllLocalUserData(): void {
  try {
    localStorage.removeItem(LOCAL_HISTORY_KEY);
    localStorage.removeItem(LOCAL_REMIXES_KEY);
    localStorage.removeItem(LOCAL_BIOMETRICS_KEY);
    localStorage.removeItem(LOCAL_READINESS_SETTINGS_KEY);
    localStorage.removeItem(LOCAL_EXERCISE_WEIGHTS_KEY);
    localStorage.removeItem(LOCAL_OWNER_UID_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface UserReadinessSettings {
  googleSheetInput?: string;
  googleSheetTitle?: string;
  appleWatchEnabled?: boolean;
  lastSyncedAt?: string;
}

const VALID_BIOMETRIC_SOURCES = new Set<BiometricSource>([
  'apple_watch',
  'sheets',
  'csv',
  'manual',
]);

function normalizeBiometricSource(raw: unknown): BiometricSource {
  if (typeof raw === 'string' && VALID_BIOMETRIC_SOURCES.has(raw as BiometricSource)) {
    return raw as BiometricSource;
  }
  return 'manual';
}

const VALID_CATEGORIES = new Set<WorkoutCategoryId>(['lower', 'upper', 'full_body', 'crossfit']);

function normalizeCategory(raw: unknown): WorkoutCategoryId {
  if (typeof raw === 'string' && VALID_CATEGORIES.has(raw as WorkoutCategoryId)) {
    return raw as WorkoutCategoryId;
  }
  return 'lower';
}

export function loadLocalHistory(): WorkoutSessionRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return sortSessionsNewestFirst(
      parsed.filter(
        (item): item is WorkoutSessionRecord =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as WorkoutSessionRecord).id === 'string' &&
          typeof (item as WorkoutSessionRecord).workoutTitle === 'string'
      )
    );
  } catch {
    return [];
  }
}

export function saveLocalHistory(sessions: WorkoutSessionRecord[]): void {
  try {
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(sessions.slice(0, 200)));
  } catch {
    // Ignore quota errors
  }
}

export function loadLocalRemixes(): WorkoutProgram[] {
  try {
    const raw = localStorage.getItem(LOCAL_REMIXES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is WorkoutProgram =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as WorkoutProgram).id === 'string' &&
        typeof (item as WorkoutProgram).title === 'string' &&
        Array.isArray((item as WorkoutProgram).sets)
    );
    return valid.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  } catch {
    return [];
  }
}

export function saveLocalRemixes(remixes: WorkoutProgram[]): void {
  try {
    localStorage.setItem(LOCAL_REMIXES_KEY, JSON.stringify(remixes.slice(0, 60)));
  } catch {
    // Ignore quota errors
  }
}

export function mergeSessions(
  localSessions: WorkoutSessionRecord[],
  cloudSessions: WorkoutSessionRecord[]
): WorkoutSessionRecord[] {
  const byId = new Map<string, WorkoutSessionRecord>();
  for (const s of localSessions) {
    byId.set(s.id, s);
  }
  for (const s of cloudSessions) {
    const existing = byId.get(s.id);
    if (!existing) {
      byId.set(s.id, s);
    } else {
      byId.set(s.id, {
        ...existing,
        ...s,
        notes: s.notes ?? existing.notes,
        effortRating: s.effortRating ?? existing.effortRating,
      });
    }
  }
  return sortSessionsNewestFirst(Array.from(byId.values()));
}

export function mergeRemixes(
  localRemixes: WorkoutProgram[],
  cloudRemixes: WorkoutProgram[]
): WorkoutProgram[] {
  const byId = new Map<string, WorkoutProgram>();
  for (const r of localRemixes) {
    byId.set(r.id, r);
  }
  for (const r of cloudRemixes) {
    byId.set(r.id, r);
  }
  return Array.from(byId.values()).sort((a, b) =>
    (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
  );
}

function getAuthenticatedUid(): string | null {
  const user = auth.currentUser;
  if (!user || !user.uid || user.emailVerified === false) return null;
  return user.uid;
}

export async function fetchCloudHistory(uid: string): Promise<WorkoutSessionRecord[]> {
  if (!uid) return [];
  const colPath = `users/${uid}/workoutSessions`;
  try {
    const q = query(collection(db, colPath), orderBy('completedAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    const records: WorkoutSessionRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      records.push({
        id: docSnap.id,
        workoutId: typeof data.workoutId === 'string' ? data.workoutId : 'unknown',
        categoryId: normalizeCategory(data.categoryId),
        workoutTitle: typeof data.workoutTitle === 'string' ? data.workoutTitle : 'אימון',
        completedAt: typeof data.completedAt === 'string' ? data.completedAt : new Date().toISOString(),
        durationSec: typeof data.durationSec === 'number' ? data.durationSec : 60,
        completedSets: typeof data.completedSets === 'number' ? data.completedSets : 0,
        totalSets: typeof data.totalSets === 'number' ? data.totalSets : 1,
        totalReps: typeof data.totalReps === 'number' ? data.totalReps : 0,
        exerciseCount: typeof data.exerciseCount === 'number' ? data.exerciseCount : 7,
        exerciseNames: Array.isArray(data.exerciseNames)
          ? data.exerciseNames.filter((x): x is string => typeof x === 'string').slice(0, 25)
          : [],
        isRemix: Boolean(data.isRemix),
        remixedFromTitle:
          typeof data.remixedFromTitle === 'string' && data.remixedFromTitle
            ? data.remixedFromTitle
            : undefined,
        effortRating: typeof data.effortRating === 'number' ? data.effortRating : undefined,
        notes: typeof data.notes === 'string' && data.notes ? data.notes : undefined,
      });
    });
    return sortSessionsNewestFirst(records);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveCloudSession(record: WorkoutSessionRecord): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid) return;
  const docId = sanitizeDocumentId(record.id, 'session');
  const docPath = `users/${uid}/workoutSessions/${docId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      workoutId: sanitizeDocumentId(record.workoutId, 'workout'),
      categoryId: normalizeCategory(record.categoryId),
      workoutTitle: record.workoutTitle.trim().slice(0, 160),
      completedAt: record.completedAt.slice(0, 40),
      durationSec: Math.max(1, Math.min(86400, Math.round(record.durationSec) || 60)),
      completedSets: Math.max(0, Math.min(200, Math.round(record.completedSets) || 0)),
      totalSets: Math.max(1, Math.min(200, Math.round(record.totalSets) || 1)),
      totalReps: Math.max(0, Math.min(20000, Math.round(record.totalReps) || 0)),
      exerciseCount: Math.max(1, Math.min(25, Math.round(record.exerciseCount) || 1)),
      exerciseNames: record.exerciseNames.slice(0, 25).map((n) => n.trim().slice(0, 120)),
      isRemix: Boolean(record.isRemix),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (record.remixedFromTitle) {
      payload.remixedFromTitle = record.remixedFromTitle.trim().slice(0, 160);
    }
    if (
      typeof record.effortRating === 'number' &&
      record.effortRating >= 1 &&
      record.effortRating <= 5
    ) {
      payload.effortRating = Math.round(record.effortRating);
    }
    if (record.notes && record.notes.trim()) {
      payload.notes = record.notes.trim().slice(0, 500);
    }

    const docRef = doc(db, 'users', uid, 'workoutSessions', docId);
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      return;
    }
    await setDoc(docRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updateCloudSessionFeedback(
  sessionId: string,
  updates: { notes?: string; effortRating?: number }
): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid) return;
  const docId = sanitizeDocumentId(sessionId, 'session');
  const docPath = `users/${uid}/workoutSessions/${docId}`;
  try {
    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.notes === 'string') {
      patch.notes = updates.notes.trim().slice(0, 500);
    }
    if (
      typeof updates.effortRating === 'number' &&
      Number.isFinite(updates.effortRating) &&
      updates.effortRating >= 1 &&
      updates.effortRating <= 5
    ) {
      patch.effortRating = Math.round(updates.effortRating);
    }
    await updateDoc(doc(db, 'users', uid, 'workoutSessions', docId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteCloudSession(sessionId: string): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid) return;
  const docId = sanitizeDocumentId(sessionId, 'session');
  const docPath = `users/${uid}/workoutSessions/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'workoutSessions', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function fetchCloudRemixes(uid: string): Promise<WorkoutProgram[]> {
  if (!uid) return [];
  const colPath = `users/${uid}/workoutRemixes`;
  try {
    const q = query(collection(db, colPath), orderBy('createdAtIso', 'asc'), limit(50));
    const snap = await getDocs(q);
    const remixes: WorkoutProgram[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const rawBlocks = Array.isArray(data.exercises) ? (data.exercises as ExerciseBlock[]) : [];
      if (rawBlocks.length === 0) return;
      const blocks: ExerciseBlock[] = rawBlocks.slice(0, 25).map((b, idx) => ({
        exerciseIndex: idx + 1,
        exerciseName: typeof b.exerciseName === 'string' ? b.exerciseName.slice(0, 120) : 'Exercise',
        originalExerciseName:
          typeof b.originalExerciseName === 'string' ? b.originalExerciseName.slice(0, 120) : undefined,
        swapReason: typeof b.swapReason === 'string' ? b.swapReason.slice(0, 180) : undefined,
        sets: Math.max(1, Math.min(10, Math.round(Number(b.sets) || 3))),
        reps: Math.max(1, Math.min(100, Math.round(Number(b.reps) || 10))),
        restAfter: Math.max(5, Math.min(300, Math.round(Number(b.restAfter) || 60))),
        lastSetRestAfter:
          typeof b.lastSetRestAfter === 'number' && Number.isFinite(b.lastSetRestAfter)
            ? Math.max(5, Math.min(300, Math.round(b.lastSetRestAfter)))
            : undefined,
        unilateral: Boolean(b.unilateral),
        sideType: b.sideType === 'arm' ? 'arm' : b.unilateral ? 'leg' : undefined,
        isCore: Boolean(b.isCore) || undefined,
      }));
      const sets = expandExerciseBlocksToSets(blocks);
      remixes.push({
        id: docSnap.id,
        categoryId: normalizeCategory(data.categoryId),
        title: typeof data.title === 'string' ? data.title : 'אימון רמיקס',
        subtitle:
          typeof data.subtitle === 'string' && data.subtitle
            ? data.subtitle
            : buildSubtitleFromSets(blocks.length, sets),
        exerciseCount: blocks.length,
        sets,
        isRemix: true,
        remixedFromId: typeof data.remixedFromId === 'string' ? data.remixedFromId : undefined,
        remixedFromTitle:
          typeof data.remixedFromTitle === 'string' ? data.remixedFromTitle : undefined,
        remixRationale: typeof data.remixRationale === 'string' ? data.remixRationale : undefined,
        focusStyle: typeof data.focusStyle === 'string' ? data.focusStyle : undefined,
        exercises: blocks,
        createdAt:
          typeof data.createdAtIso === 'string' ? data.createdAtIso : new Date().toISOString(),
      });
    });
    return remixes;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveCloudRemix(program: WorkoutProgram): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid) return;
  const docId = sanitizeDocumentId(program.id, 'remix');
  const docPath = `users/${uid}/workoutRemixes/${docId}`;
  try {
    const blocks = summarizeWorkoutToBlocks(program)
      .slice(0, 25)
      .map((b, idx) => {
        const cleanBlock: Record<string, unknown> = {
          exerciseIndex: idx + 1,
          exerciseName: b.exerciseName.trim().slice(0, 120),
          sets: Math.max(1, Math.min(10, Math.round(b.sets) || 3)),
          reps: Math.max(1, Math.min(100, Math.round(b.reps) || 10)),
          restAfter: Math.max(5, Math.min(300, Math.round(b.restAfter) || 60)),
          unilateral: Boolean(b.unilateral),
        };
        if (b.originalExerciseName) {
          cleanBlock.originalExerciseName = b.originalExerciseName.trim().slice(0, 120);
        }
        if (b.swapReason) {
          cleanBlock.swapReason = b.swapReason.trim().slice(0, 180);
        }
        if (typeof b.lastSetRestAfter === 'number' && Number.isFinite(b.lastSetRestAfter)) {
          cleanBlock.lastSetRestAfter = Math.max(5, Math.min(300, Math.round(b.lastSetRestAfter)));
        }
        if (b.unilateral && (b.sideType === 'leg' || b.sideType === 'arm')) {
          cleanBlock.sideType = b.sideType;
        }
        if (b.isCore) {
          cleanBlock.isCore = true;
        }
        return cleanBlock;
      });

    const payload: Record<string, unknown> = {
      ownerId: uid,
      categoryId: normalizeCategory(program.categoryId),
      title: program.title.trim().slice(0, 160),
      subtitle: program.subtitle.trim().slice(0, 200),
      remixedFromId: sanitizeDocumentId(program.remixedFromId ?? 'base', 'base'),
      remixedFromTitle: (program.remixedFromTitle ?? program.title).trim().slice(0, 160),
      remixRationale: (program.remixRationale ?? '').trim().slice(0, 400),
      focusStyle: (program.focusStyle ?? 'ברוח זהה').trim().slice(0, 80),
      exercises: blocks,
      createdAtIso: (program.createdAt ?? new Date().toISOString()).slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const docRef = doc(db, 'users', uid, 'workoutRemixes', docId);
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      return;
    }
    await setDoc(docRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function deleteCloudRemix(remixId: string): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid) return;
  const docId = sanitizeDocumentId(remixId, 'remix');
  const docPath = `users/${uid}/workoutRemixes/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'workoutRemixes', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export function loadLocalBiometrics(): BiometricRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_BIOMETRICS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is BiometricRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as BiometricRecord).date === 'string' &&
        typeof (item as BiometricRecord).hrvMs === 'number' &&
        typeof (item as BiometricRecord).rhrBpm === 'number' &&
        typeof (item as BiometricRecord).sleepHours === 'number'
    );
    return mergeBiometricRecords([], valid);
  } catch {
    return [];
  }
}

export function saveLocalBiometrics(records: BiometricRecord[]): void {
  try {
    localStorage.setItem(LOCAL_BIOMETRICS_KEY, JSON.stringify(records.slice(-180)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalReadinessSettings(): UserReadinessSettings {
  try {
    const raw = localStorage.getItem(LOCAL_READINESS_SETTINGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const obj = parsed as Record<string, unknown>;
    return {
      googleSheetInput:
        typeof obj.googleSheetInput === 'string' ? obj.googleSheetInput.slice(0, 300) : undefined,
      googleSheetTitle:
        typeof obj.googleSheetTitle === 'string' ? obj.googleSheetTitle.slice(0, 160) : undefined,
      appleWatchEnabled:
        typeof obj.appleWatchEnabled === 'boolean' ? obj.appleWatchEnabled : undefined,
      lastSyncedAt:
        typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt.slice(0, 40) : undefined,
    };
  } catch {
    return {};
  }
}

export function saveLocalReadinessSettings(settings: UserReadinessSettings): void {
  try {
    localStorage.setItem(LOCAL_READINESS_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchCloudBiometrics(uid: string): Promise<BiometricRecord[]> {
  if (!uid) return [];
  const colPath = `users/${uid}/biometrics`;
  try {
    const q = query(collection(db, colPath), orderBy('date', 'desc'), limit(90));
    const snap = await getDocs(q);
    const records: BiometricRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const date = normalizeIsoDateString(typeof data.date === 'string' ? data.date : docSnap.id);
      if (!date) return;
      if (
        typeof data.hrvMs !== 'number' ||
        typeof data.rhrBpm !== 'number' ||
        typeof data.sleepHours !== 'number'
      ) {
        return;
      }
      records.push({
        date,
        hrvMs: data.hrvMs,
        hrv30dAvg: typeof data.hrv30dAvg === 'number' ? data.hrv30dAvg : data.hrvMs,
        rhrBpm: data.rhrBpm,
        rhr30dAvg: typeof data.rhr30dAvg === 'number' ? data.rhr30dAvg : data.rhrBpm,
        sleepHours: data.sleepHours,
        source: normalizeBiometricSource(data.source),
      });
    });
    return mergeBiometricRecords([], records);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveCloudBiometric(record: BiometricRecord): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid) return;
  const dateId = normalizeIsoDateString(record.date);
  if (!dateId) return;

  const docRef = doc(db, 'users', uid, 'biometrics', dateId);
  const docPath = `users/${uid}/biometrics/${dateId}`;

  const clampNum = (val: number, min: number, max: number) =>
    Math.round(Math.max(min, Math.min(max, Number.isFinite(val) ? val : min)) * 100) / 100;

  const fields = {
    hrvMs: clampNum(record.hrvMs, 5, 300),
    hrv30dAvg: clampNum(record.hrv30dAvg || record.hrvMs, 5, 300),
    rhrBpm: clampNum(record.rhrBpm, 25, 180),
    rhr30dAvg: clampNum(record.rhr30dAvg || record.rhrBpm, 25, 180),
    sleepHours: clampNum(record.sleepHours, 0, 24),
    source: normalizeBiometricSource(record.source),
  };

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: uid,
        date: dateId,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function saveCloudBiometricsList(records: BiometricRecord[]): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid || records.length === 0) return;
  // Sync latest 30 days to stay well within Firestore quota
  const recent = records.slice(-30);
  await Promise.all(recent.map((rec) => saveCloudBiometric(rec).catch(() => {})));
}

export async function fetchCloudReadinessSettings(uid: string): Promise<UserReadinessSettings | null> {
  if (!uid) return null;
  const docPath = `users/${uid}/settings/readiness`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'readiness'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      googleSheetInput:
        typeof data.googleSheetInput === 'string' ? data.googleSheetInput : undefined,
      googleSheetTitle:
        typeof data.googleSheetTitle === 'string' ? data.googleSheetTitle : undefined,
      appleWatchEnabled:
        typeof data.appleWatchEnabled === 'boolean' ? data.appleWatchEnabled : undefined,
      lastSyncedAt: typeof data.lastSyncedAt === 'string' ? data.lastSyncedAt : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveCloudReadinessSettings(
  updates: UserReadinessSettings
): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid) return;
  const docRef = doc(db, 'users', uid, 'settings', 'readiness');
  const docPath = `users/${uid}/settings/readiness`;

  const cleanFields: Record<string, unknown> = {};
  if (typeof updates.googleSheetInput === 'string') {
    cleanFields.googleSheetInput = updates.googleSheetInput.trim().slice(0, 300);
  }
  if (typeof updates.googleSheetTitle === 'string') {
    cleanFields.googleSheetTitle = updates.googleSheetTitle.trim().slice(0, 160);
  }
  if (typeof updates.appleWatchEnabled === 'boolean') {
    cleanFields.appleWatchEnabled = updates.appleWatchEnabled;
  }
  if (typeof updates.lastSyncedAt === 'string') {
    cleanFields.lastSyncedAt = updates.lastSyncedAt.trim().slice(0, 40);
  }

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        ...cleanFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: uid,
        ...cleanFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export function loadLocalExerciseWeights(): Record<string, ExerciseWeightRecord> {
  try {
    const raw = localStorage.getItem(LOCAL_EXERCISE_WEIGHTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, ExerciseWeightRecord> = {};
    for (const value of Object.values(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Partial<ExerciseWeightRecord>;
      if (typeof item.exerciseName !== 'string' || !item.exerciseName.trim()) continue;
      if (typeof item.lastWeightKg !== 'number' || !Number.isFinite(item.lastWeightKg)) continue;
      const key =
        typeof item.exerciseKey === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(item.exerciseKey)
          ? item.exerciseKey
          : normalizeExerciseWeightKey(item.exerciseName);
      out[key] = {
        exerciseKey: key,
        exerciseName: item.exerciseName.trim().slice(0, 120),
        lastWeightKg: roundWeightKg(item.lastWeightKg),
        lastReps:
          typeof item.lastReps === 'number' && Number.isFinite(item.lastReps)
            ? Math.max(1, Math.min(100, Math.round(item.lastReps)))
            : 8,
        bestWeightKg: roundWeightKg(
          typeof item.bestWeightKg === 'number' && Number.isFinite(item.bestWeightKg)
            ? Math.max(item.bestWeightKg, item.lastWeightKg)
            : item.lastWeightKg
        ),
        sessionsCount:
          typeof item.sessionsCount === 'number' && Number.isFinite(item.sessionsCount)
            ? Math.max(1, Math.min(10000, Math.round(item.sessionsCount)))
            : 1,
        lastLoggedAt:
          typeof item.lastLoggedAt === 'string' && item.lastLoggedAt.trim()
            ? item.lastLoggedAt.slice(0, 40)
            : new Date().toISOString(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLocalExerciseWeights(map: Record<string, ExerciseWeightRecord>): void {
  try {
    const entries = Object.entries(map).slice(0, 200);
    localStorage.setItem(LOCAL_EXERCISE_WEIGHTS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchCloudExerciseWeights(
  uid: string
): Promise<Record<string, ExerciseWeightRecord>> {
  if (!uid) return {};
  const colPath = `users/${uid}/exerciseWeights`;
  try {
    const q = query(collection(db, colPath), limit(150));
    const snap = await getDocs(q);
    const out: Record<string, ExerciseWeightRecord> = {};
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      if (
        typeof data.exerciseName !== 'string' ||
        !data.exerciseName.trim() ||
        typeof data.lastWeightKg !== 'number'
      ) {
        return;
      }
      const key =
        typeof data.exerciseKey === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(data.exerciseKey)
          ? data.exerciseKey
          : docSnap.id;
      out[key] = {
        exerciseKey: key,
        exerciseName: data.exerciseName.trim().slice(0, 120),
        lastWeightKg: roundWeightKg(data.lastWeightKg),
        lastReps:
          typeof data.lastReps === 'number'
            ? Math.max(1, Math.min(100, Math.round(data.lastReps)))
            : 8,
        bestWeightKg: roundWeightKg(
          typeof data.bestWeightKg === 'number'
            ? Math.max(data.bestWeightKg, data.lastWeightKg)
            : data.lastWeightKg
        ),
        sessionsCount:
          typeof data.sessionsCount === 'number'
            ? Math.max(1, Math.min(10000, Math.round(data.sessionsCount)))
            : 1,
        lastLoggedAt:
          typeof data.lastLoggedAt === 'string' && data.lastLoggedAt.trim()
            ? data.lastLoggedAt.slice(0, 40)
            : new Date().toISOString(),
      };
    });
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveCloudExerciseWeight(record: ExerciseWeightRecord): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid) return;
  const exerciseKey = normalizeExerciseWeightKey(record.exerciseName);
  const docRef = doc(db, 'users', uid, 'exerciseWeights', exerciseKey);
  const docPath = `users/${uid}/exerciseWeights/${exerciseKey}`;

  const fields = {
    exerciseName: record.exerciseName.trim().slice(0, 120),
    lastWeightKg: roundWeightKg(record.lastWeightKg),
    lastReps: Math.max(1, Math.min(100, Math.round(record.lastReps) || 8)),
    bestWeightKg: roundWeightKg(Math.max(record.bestWeightKg, record.lastWeightKg)),
    sessionsCount: Math.max(1, Math.min(10000, Math.round(record.sessionsCount) || 1)),
    lastLoggedAt: (record.lastLoggedAt || new Date().toISOString()).slice(0, 40),
  };

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: uid,
        exerciseKey,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

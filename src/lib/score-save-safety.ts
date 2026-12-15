// Safeguards for scoring during connection interruptions: a per-device backup
// of unsaved entries and the rules for retrying a failed save.

export const SCORE_BACKUP_VERSION = 1;
export const SCORE_BACKUP_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_SAVE_RETRIES = 4;

export interface ScoreDraftState {
  fieldScores: Record<string, { field_id: string; points: number; notes: string }>;
  skillSelections: Record<string, string>;
  deductionCounts: Record<string, number>;
  deductionWarnings: Record<string, number>;
  comments: string;
}

export interface ScoreBackup {
  version: number;
  savedAt: string;
  templateId: string | null;
  /** updated_at of the server draft the form was loaded from, if any. */
  baseUpdatedAt: string | null;
  state: ScoreDraftState;
}

type BackupStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const defaultStorage = (): BackupStorage | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

export const scoreBackupKey = (userId: string, submissionId: string, panelKey: string | null) =>
  `cheermatch:score-backup:v${SCORE_BACKUP_VERSION}:${userId}:${submissionId}:${panelKey || 'all'}`;

export function readScoreBackup(key: string, storage: BackupStorage | null = defaultStorage()): ScoreBackup | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== SCORE_BACKUP_VERSION || typeof parsed.savedAt !== 'string') return null;
    const s = parsed.state;
    if (!s || typeof s.fieldScores !== 'object' || typeof s.comments !== 'string') return null;
    return parsed as ScoreBackup;
  } catch {
    return null;
  }
}

export function writeScoreBackup(key: string, backup: Omit<ScoreBackup, 'version'>, storage: BackupStorage | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify({ version: SCORE_BACKUP_VERSION, ...backup }));
    return true;
  } catch {
    return false;
  }
}

export function clearScoreBackup(key: string, storage: BackupStorage | null = defaultStorage()) {
  try {
    storage?.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

/**
 * A device backup is restored only over an editable score, for the same
 * template, and only when it is newer than what the portal holds: either it
 * was typed on top of the very draft the portal still has, or it was written
 * after the portal's draft was last saved.
 */
export function shouldRestoreScoreBackup(
  backup: ScoreBackup | null,
  server: { templateId: string | null; status: string | null; updatedAt: string | null },
  now: number = Date.now(),
): boolean {
  if (!backup) return false;
  if (server.status === 'submitted' || server.status === 'locked') return false;
  if ((backup.templateId ?? null) !== (server.templateId ?? null)) return false;
  const savedAt = Date.parse(backup.savedAt);
  if (!Number.isFinite(savedAt) || now - savedAt > SCORE_BACKUP_MAX_AGE_MS) return false;
  if (!server.updatedAt) return true;
  if (backup.baseUpdatedAt && backup.baseUpdatedAt === server.updatedAt) return true;
  return savedAt > Date.parse(server.updatedAt);
}

const TRANSIENT_CODE = /^(PGRST00[0-3]|08|53|57)/;
const TRANSIENT_MESSAGE = /failed to fetch|fetch failed|networkerror|network request failed|load failed|timed? ?out|connection|gateway|service unavailable|temporarily unavailable|upstream/i;

/** True for connection/outage failures worth retrying; false for rule or permission errors. */
export function isTransientSaveError(error: unknown): boolean {
  if (!error) return false;
  const e = error as { transient?: boolean; code?: string; message?: string; status?: number };
  if (e.transient === true) return true;
  if (typeof e.status === 'number' && e.status >= 500) return true;
  if (typeof e.code === 'string' && TRANSIENT_CODE.test(e.code)) return true;
  return TRANSIENT_MESSAGE.test(String(e.message ?? ''));
}

export const saveRetryDelay = (attempt: number) => Math.min(2000 * 2 ** attempt, 15000);

export const shouldRetrySave = (failureCount: number, error: unknown) =>
  failureCount < MAX_SAVE_RETRIES && isTransientSaveError(error);

export function scoreSaveErrorMessage(error: unknown): string {
  if (isTransientSaveError(error)) return "The portal couldn't be reached.";
  return String((error as { message?: string })?.message || 'The save did not go through.');
}

/** Thrown when the portal did not confirm what was written; safe to retry. */
export function unconfirmedSaveError(): Error & { transient: true } {
  return Object.assign(new Error('The portal did not confirm the save.'), { transient: true as const });
}

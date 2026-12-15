import { describe, expect, it } from 'vitest';
import {
  MAX_SAVE_RETRIES, clearScoreBackup, isTransientSaveError, readScoreBackup, scoreBackupKey,
  shouldRestoreScoreBackup, shouldRetrySave, unconfirmedSaveError, writeScoreBackup, type ScoreBackup,
} from './score-save-safety';

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};

const state = {
  fieldScores: { f1: { field_id: 'f1', points: 7.5, notes: '' } },
  skillSelections: {}, deductionCounts: {}, deductionWarnings: {}, comments: 'Sharp motions',
};
const NOW = Date.parse('2026-12-15T20:00:00Z');
const backup = (over: Partial<ScoreBackup> = {}): ScoreBackup => ({
  version: 1, savedAt: '2026-12-15T19:00:00Z', templateId: 't1', baseUpdatedAt: null, state, ...over,
});

describe('device backup of unsaved scores', () => {
  it('keeps each judge, team and panel separate', () => {
    expect(scoreBackupKey('u1', 's1', 'p1')).not.toBe(scoreBackupKey('u1', 's1', 'p2'));
    expect(scoreBackupKey('u1', 's1', 'p1')).not.toBe(scoreBackupKey('u2', 's1', 'p1'));
    expect(scoreBackupKey('u1', 's1', 'p1')).not.toBe(scoreBackupKey('u1', 's2', 'p1'));
  });

  it('reads back exactly what was typed and can be cleared', () => {
    const storage = memoryStorage();
    const key = scoreBackupKey('u1', 's1', 'p1');
    expect(writeScoreBackup(key, { savedAt: '2026-12-15T19:00:00Z', templateId: 't1', baseUpdatedAt: null, state }, storage)).toBe(true);
    expect(readScoreBackup(key, storage)?.state).toEqual(state);
    clearScoreBackup(key, storage);
    expect(readScoreBackup(key, storage)).toBeNull();
  });

  it('ignores unreadable backups instead of failing', () => {
    const storage = memoryStorage();
    storage.setItem('k', '{not json');
    expect(readScoreBackup('k', storage)).toBeNull();
    expect(readScoreBackup('k', null)).toBeNull();
  });

  it('restores entries typed before any draft was saved', () => {
    expect(shouldRestoreScoreBackup(backup(), { templateId: 't1', status: null, updatedAt: null }, NOW)).toBe(true);
  });

  it('restores entries typed on top of the draft the portal still holds', () => {
    const server = { templateId: 't1', status: 'in_progress', updatedAt: '2026-12-15T19:30:00Z' };
    expect(shouldRestoreScoreBackup(backup({ baseUpdatedAt: '2026-12-15T19:30:00Z' }), server, NOW)).toBe(true);
  });

  it('restores entries typed after the portal draft was last saved', () => {
    const server = { templateId: 't1', status: 'in_progress', updatedAt: '2026-12-15T18:00:00Z' };
    expect(shouldRestoreScoreBackup(backup({ baseUpdatedAt: '2026-12-15T17:00:00Z' }), server, NOW)).toBe(true);
  });

  it('never restores over a newer portal draft, a submitted score or another template', () => {
    const newer = { templateId: 't1', status: 'in_progress', updatedAt: '2026-12-15T19:30:00Z' };
    expect(shouldRestoreScoreBackup(backup({ baseUpdatedAt: '2026-12-15T17:00:00Z' }), newer, NOW)).toBe(false);
    expect(shouldRestoreScoreBackup(backup(), { templateId: 't1', status: 'submitted', updatedAt: null }, NOW)).toBe(false);
    expect(shouldRestoreScoreBackup(backup(), { templateId: 't1', status: 'locked', updatedAt: null }, NOW)).toBe(false);
    expect(shouldRestoreScoreBackup(backup(), { templateId: 't2', status: null, updatedAt: null }, NOW)).toBe(false);
    expect(shouldRestoreScoreBackup(null, { templateId: 't1', status: null, updatedAt: null }, NOW)).toBe(false);
  });

  it('drops backups older than 30 days', () => {
    expect(shouldRestoreScoreBackup(backup({ savedAt: '2026-11-01T00:00:00Z' }), { templateId: 't1', status: null, updatedAt: null }, NOW)).toBe(false);
  });
});

describe('retrying a failed save', () => {
  it('retries connection and outage failures', () => {
    expect(isTransientSaveError({ message: 'TypeError: Failed to fetch' })).toBe(true);
    expect(isTransientSaveError({ message: 'Load failed' })).toBe(true);
    expect(isTransientSaveError({ code: 'PGRST002', message: 'Could not query the database' })).toBe(true);
    expect(isTransientSaveError({ code: '57014', message: 'canceling statement' })).toBe(true);
    expect(isTransientSaveError({ message: 'upstream connect error' })).toBe(true);
    expect(isTransientSaveError(unconfirmedSaveError())).toBe(true);
  });

  it('does not retry rule or permission errors', () => {
    expect(isTransientSaveError({ code: '42501', message: 'new row violates row-level security policy' })).toBe(false);
    expect(isTransientSaveError({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBe(false);
    expect(isTransientSaveError(new Error('This event is not open for scoring yet.'))).toBe(false);
    expect(isTransientSaveError(new Error('This score has already been submitted. Contact an admin to make changes.'))).toBe(false);
  });

  it('gives up after the retry limit so the judge is told', () => {
    const offline = { message: 'Failed to fetch' };
    expect(shouldRetrySave(0, offline)).toBe(true);
    expect(shouldRetrySave(MAX_SAVE_RETRIES - 1, offline)).toBe(true);
    expect(shouldRetrySave(MAX_SAVE_RETRIES, offline)).toBe(false);
    expect(shouldRetrySave(0, { code: '42501', message: 'denied' })).toBe(false);
  });
});

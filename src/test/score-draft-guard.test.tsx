import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useScoreDraftGuard } from '@/hooks/useScoreDraftGuard';
import { readScoreBackup, type ScoreDraftState } from '@/lib/score-save-safety';

const KEY = 'cheermatch:score-backup:test';
const make = (points: number, comments = ''): ScoreDraftState => ({
  fieldScores: { f1: { field_id: 'f1', points, notes: '' } },
  skillSelections: {}, deductionCounts: {}, deductionWarnings: {}, comments,
});
const render = (initial: ScoreDraftState, enabled = true) =>
  renderHook(({ state, on }) => useScoreDraftGuard({ storageKey: KEY, enabled: on, state, templateId: 't1', baseUpdatedAt: null }),
    { initialProps: { state: initial, on: enabled } });

describe('unsaved score protection', () => {
  beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); });
  afterEach(() => { vi.useRealTimers(); });

  it('treats a freshly loaded form as saved, including values derived right after load', () => {
    const { result, rerender } = render(make(0));
    act(() => result.current.begin(false));
    rerender({ state: make(2), on: true }); // derived driver total settles
    act(() => { vi.advanceTimersByTime(250); });
    expect(result.current.dirty).toBe(false);
    expect(readScoreBackup(KEY)).toBeNull();
  });

  it('keeps every edit on the device until the portal confirms the save', () => {
    const { result, rerender } = render(make(0));
    act(() => result.current.begin(false));
    act(() => { vi.advanceTimersByTime(250); });
    rerender({ state: make(7.5, 'Sharp'), on: true });
    expect(result.current.dirty).toBe(true);
    expect(readScoreBackup(KEY)?.state.fieldScores.f1.points).toBe(7.5);
    expect(readScoreBackup(KEY)?.state.comments).toBe('Sharp');

    const saved = result.current.serialized.current;
    act(() => result.current.markSaved(saved));
    expect(result.current.dirty).toBe(false);
    expect(readScoreBackup(KEY)).toBeNull();
  });

  it('keeps edits made while a save was in flight', () => {
    const { result, rerender } = render(make(0));
    act(() => result.current.begin(false));
    act(() => { vi.advanceTimersByTime(250); });
    rerender({ state: make(7), on: true });
    const saved = result.current.serialized.current;
    rerender({ state: make(8), on: true });
    act(() => result.current.markSaved(saved));
    expect(result.current.dirty).toBe(true);
    expect(readScoreBackup(KEY)?.state.fieldScores.f1.points).toBe(8);
  });

  it('counts an edit made the instant the form opens', () => {
    const { result, rerender } = render(make(0));
    act(() => result.current.begin(false));
    act(() => { document.dispatchEvent(new Event('pointerdown')); });
    rerender({ state: make(6), on: true });
    expect(result.current.dirty).toBe(true);
    expect(readScoreBackup(KEY)?.state.fieldScores.f1.points).toBe(6);
  });

  it('stays unsaved after restoring from the device', () => {
    const { result } = render(make(9));
    act(() => result.current.begin(true));
    act(() => { vi.advanceTimersByTime(250); });
    expect(result.current.dirty).toBe(true);
  });

  it('warns before the tab is closed only while there are unsaved scores', () => {
    const { result, rerender } = render(make(0));
    act(() => result.current.begin(false));
    act(() => { vi.advanceTimersByTime(250); });
    const fire = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(fire()).toBe(false);
    rerender({ state: make(5), on: true });
    expect(fire()).toBe(true);
  });

  it('backs up nothing for a locked score', () => {
    const { result, rerender } = render(make(0), false);
    act(() => result.current.begin(false));
    act(() => { vi.advanceTimersByTime(250); });
    rerender({ state: make(5), on: false });
    expect(result.current.dirty).toBe(false);
    expect(readScoreBackup(KEY)).toBeNull();
  });
});

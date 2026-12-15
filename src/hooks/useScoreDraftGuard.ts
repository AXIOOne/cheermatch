import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clearScoreBackup, writeScoreBackup, type ScoreDraftState } from '@/lib/score-save-safety';
import { useLeaveWarning } from '@/hooks/useOnlineStatus';

const RESTORED = '\u0000restored';
const SETTLE_MS = 200;

interface Options {
  storageKey: string | null;
  /** False while the score is locked or not editable: nothing is backed up. */
  enabled: boolean;
  state: ScoreDraftState;
  templateId: string | null;
  baseUpdatedAt: string | null;
}

// Tracks whether the scoring form differs from what the portal holds, mirrors
// unsaved entries to this device as they are typed, and warns before the tab
// is closed. `begin` is called each time the form is (re)loaded.
export function useScoreDraftGuard({ storageKey, enabled, state, templateId, baseUpdatedAt }: Options) {
  const serialized = useMemo(() => JSON.stringify(state), [state]);
  const latest = useRef(serialized);
  latest.current = serialized;
  const meta = useRef({ storageKey, templateId, baseUpdatedAt, state });
  meta.current = { storageKey, templateId, baseUpdatedAt, state };

  const baseline = useRef<string | null>(null);
  const settling = useRef(false);
  const activeKey = useRef<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [epoch, setEpoch] = useState(0);

  const begin = useCallback((restoredFromDevice: boolean) => {
    activeKey.current = meta.current.storageKey;
    if (restoredFromDevice) {
      baseline.current = RESTORED;
      settling.current = false;
    } else {
      // Derived values (driver totals, generated comments) settle right after
      // loading; the baseline is taken once they have.
      baseline.current = null;
      settling.current = true;
    }
    setEpoch((e) => e + 1);
  }, []);

  // The first key press or click after loading ends the settling period at
  // once, so an edit made straight after the form opens still counts.
  useEffect(() => {
    if (!settling.current) return;
    const settleNow = () => {
      if (!settling.current) return;
      settling.current = false;
      baseline.current = latest.current;
    };
    document.addEventListener('pointerdown', settleNow, true);
    document.addEventListener('keydown', settleNow, true);
    return () => {
      document.removeEventListener('pointerdown', settleNow, true);
      document.removeEventListener('keydown', settleNow, true);
    };
  }, [epoch]);

  useEffect(() => {
    if (storageKey !== activeKey.current) {
      setDirty(false);
      return;
    }
    if (settling.current) {
      const timer = setTimeout(() => {
        if (!settling.current) return;
        settling.current = false;
        baseline.current = latest.current;
        setDirty(false);
      }, SETTLE_MS);
      return () => clearTimeout(timer);
    }
    if (baseline.current === null) return;
    const isDirty = serialized !== baseline.current;
    setDirty(isDirty);
    if (isDirty && enabled && storageKey) {
      writeScoreBackup(storageKey, {
        savedAt: new Date().toISOString(),
        templateId: meta.current.templateId,
        baseUpdatedAt: meta.current.baseUpdatedAt,
        state: meta.current.state,
      });
    }
  }, [serialized, epoch, enabled, storageKey]);

  /** Call after the portal confirmed a save of `savedSerialized`. */
  const markSaved = useCallback((savedSerialized: string) => {
    settling.current = false;
    baseline.current = savedSerialized;
    const stillDirty = latest.current !== savedSerialized;
    setDirty(stillDirty);
    if (!stillDirty && activeKey.current) clearScoreBackup(activeKey.current);
  }, []);

  const clearBackup = useCallback(() => {
    if (meta.current.storageKey) clearScoreBackup(meta.current.storageKey);
  }, []);

  useLeaveWarning(dirty && enabled);

  return { dirty: dirty && enabled, begin, markSaved, clearBackup, serialized: latest };
}

import { AlertTriangle, CloudOff, History, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type ScoreSaveState = 'idle' | 'retrying' | 'paused' | 'failed';

interface Props {
  state: ScoreSaveState;
  online: boolean;
  dirty: boolean;
  /** True when unsaved entries are mirrored to this device. */
  deviceBackup: boolean;
  errorMessage?: string | null;
  restoredAt?: string | null;
  onRetry?: () => void;
  onDiscardRestored?: () => void;
  className?: string;
}

const row = 'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm';

// Persistent save status for scoring screens: stays visible until the problem
// is resolved, unlike a toast.
export function ScoreSaveStatus({
  state, online, dirty, deviceBackup, errorMessage, restoredAt, onRetry, onDiscardRestored, className,
}: Props) {
  const kept = deviceBackup ? 'Your scores are kept on this device.' : 'Keep this window open so your entries are not lost.';
  const rows: JSX.Element[] = [];

  if (state === 'failed') {
    rows.push(
      <div key="failed" role="alert" className={cn(row, 'border-destructive/50 bg-destructive/10 text-destructive')}>
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span className="font-medium">Not saved.</span>
        <span>{errorMessage ? `${errorMessage} ` : ''}{kept}</span>
        {onRetry && <Button size="sm" variant="outline" className="ml-auto h-7" onClick={onRetry}>Try again</Button>}
      </div>,
    );
  } else if (state === 'retrying') {
    rows.push(
      <div key="retrying" role="status" className={cn(row, 'border-warning/50 bg-warning/10 text-warning')}>
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        <span className="font-medium">Not saved yet — trying again…</span>
        <span>{kept}</span>
      </div>,
    );
  } else if (state === 'paused' || !online) {
    rows.push(
      <div key="offline" role="status" className={cn(row, 'border-warning/50 bg-warning/10 text-warning')}>
        <CloudOff className="h-4 w-4 shrink-0" />
        <span className="font-medium">You're offline.</span>
        <span>
          {state === 'paused'
            ? `${kept} Your save will finish when you reconnect.`
            : `${kept} Save again once you reconnect.`}
        </span>
      </div>,
    );
  }

  if (restoredAt) {
    rows.push(
      <div key="restored" role="status" className={cn(row, 'border-primary/40 bg-primary/10 text-foreground')}>
        <History className="h-4 w-4 shrink-0 text-primary" />
        <span className="font-medium">Restored unsaved scores from this device.</span>
        <span className="text-muted-foreground">
          Last typed {new Date(restoredAt).toLocaleString()}. They are not saved to the portal yet.
        </span>
        {onDiscardRestored && (
          <Button size="sm" variant="ghost" className="ml-auto h-7" onClick={onDiscardRestored}>Discard</Button>
        )}
      </div>,
    );
  }

  if (rows.length === 0 && dirty) {
    rows.push(
      <p key="dirty" role="status" className="text-xs text-muted-foreground">
        Unsaved changes{deviceBackup ? ' — kept on this device until you save.' : '.'}
      </p>,
    );
  }

  if (rows.length === 0) return null;
  return <div className={cn('space-y-2', className)}>{rows}</div>;
}

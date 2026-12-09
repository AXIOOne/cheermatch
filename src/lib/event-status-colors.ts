/**
 * Event status display rules: one label and one distinct color per status.
 * Colors are the `--status-*` tokens in src/index.css, exposed to Tailwind as
 * `bg-status-*` / `text-status-*-foreground`, so light and dark mode stay in sync.
 */

export const EVENT_STATUSES = [
  'draft',
  'registration_open',
  'registration_closed',
  'open_for_capture',
  'open_for_scoring',
  'in_progress',
  'completed',
  'archived',
] as const;

export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Draft',
  registration_open: 'Registration Open',
  registration_closed: 'Registration Closed',
  open_for_capture: 'Open for Capture',
  open_for_scoring: 'Open for Scoring',
  in_progress: 'In Progress',
  completed: 'Completed',
  archived: 'Archived',
};

/** Tailwind classes for the status pill; each status has its own color token. */
export const EVENT_STATUS_BADGE_CLASSES: Record<EventStatus, string> = {
  draft: 'bg-status-draft text-status-draft-foreground border-status-draft-foreground/20',
  registration_open:
    'bg-status-registration-open text-status-registration-open-foreground border-status-registration-open-foreground/20',
  registration_closed:
    'bg-status-registration-closed text-status-registration-closed-foreground border-status-registration-closed-foreground/20',
  open_for_capture:
    'bg-status-open-for-capture text-status-open-for-capture-foreground border-status-open-for-capture-foreground/20',
  open_for_scoring:
    'bg-status-open-for-scoring text-status-open-for-scoring-foreground border-status-open-for-scoring-foreground/20',
  in_progress:
    'bg-status-in-progress text-status-in-progress-foreground border-status-in-progress-foreground/20',
  completed:
    'bg-status-completed text-status-completed-foreground border-status-completed-foreground/20',
  archived: 'bg-status-archived text-status-archived-foreground border-status-archived-foreground/20',
};

/** Solid swatches for charts (recharts) that cannot use Tailwind classes. */
export const EVENT_STATUS_CHART_COLORS: Record<EventStatus, string> = {
  draft: '#64748b',
  registration_open: '#16a34a',
  registration_closed: '#d97706',
  open_for_capture: '#0891b2',
  open_for_scoring: '#2f8fd6',
  in_progress: '#ea580c',
  completed: '#9333ea',
  archived: '#78716c',
};

const FALLBACK_BADGE_CLASS = 'bg-muted text-muted-foreground border-border';

const isEventStatus = (status?: string | null): status is EventStatus =>
  !!status && (EVENT_STATUSES as readonly string[]).includes(status);

/** Label for any status string, falling back to the raw value. */
export function eventStatusLabel(status?: string | null): string {
  return isEventStatus(status) ? EVENT_STATUS_LABELS[status] : (status || 'Unknown');
}

/** Badge classes for any status string; unknown statuses get a neutral pill. */
export function eventStatusBadgeClass(status?: string | null): string {
  return isEventStatus(status) ? EVENT_STATUS_BADGE_CLASSES[status] : FALLBACK_BADGE_CLASS;
}

/** Chart swatch for any status string; unknown statuses use the neutral gray. */
export function eventStatusChartColor(status?: string | null): string {
  return isEventStatus(status) ? EVENT_STATUS_CHART_COLORS[status] : EVENT_STATUS_CHART_COLORS.draft;
}

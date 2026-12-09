import { describe, expect, it } from 'vitest';
import {
  EVENT_STATUSES,
  EVENT_STATUS_BADGE_CLASSES,
  EVENT_STATUS_CHART_COLORS,
  EVENT_STATUS_LABELS,
  eventStatusBadgeClass,
  eventStatusChartColor,
  eventStatusLabel,
} from './event-status-colors';

describe('event status colors', () => {
  it('covers all eight event statuses', () => {
    expect(EVENT_STATUSES).toHaveLength(8);
    expect(Object.keys(EVENT_STATUS_LABELS).sort()).toEqual([...EVENT_STATUSES].sort());
    expect(Object.keys(EVENT_STATUS_BADGE_CLASSES).sort()).toEqual([...EVENT_STATUSES].sort());
    expect(Object.keys(EVENT_STATUS_CHART_COLORS).sort()).toEqual([...EVENT_STATUSES].sort());
  });

  it('gives every status its own badge color', () => {
    const classes = EVENT_STATUSES.map((s) => EVENT_STATUS_BADGE_CLASSES[s]);
    expect(new Set(classes).size).toBe(EVENT_STATUSES.length);
    // each status must use its own color token, not a shared one
    for (const status of EVENT_STATUSES) {
      expect(EVENT_STATUS_BADGE_CLASSES[status]).toContain(`bg-status-${status.replace(/_/g, '-')}`);
    }
  });

  it('gives every status its own chart swatch', () => {
    const colors = EVENT_STATUSES.map((s) => EVENT_STATUS_CHART_COLORS[s]);
    expect(new Set(colors).size).toBe(EVENT_STATUSES.length);
    for (const color of colors) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('uses a neutral pill for unknown or missing statuses', () => {
    expect(eventStatusBadgeClass('something_new')).toBe('bg-muted text-muted-foreground border-border');
    expect(eventStatusBadgeClass(null)).toBe('bg-muted text-muted-foreground border-border');
    expect(eventStatusLabel('something_new')).toBe('something_new');
    expect(eventStatusLabel(null)).toBe('Unknown');
    expect(eventStatusChartColor(null)).toBe(EVENT_STATUS_CHART_COLORS.draft);
  });

  it('keeps the labels the portal already uses', () => {
    expect(eventStatusLabel('registration_open')).toBe('Registration Open');
    expect(eventStatusLabel('open_for_capture')).toBe('Open for Capture');
    expect(eventStatusLabel('open_for_scoring')).toBe('Open for Scoring');
    expect(eventStatusLabel('in_progress')).toBe('In Progress');
    expect(eventStatusLabel('completed')).toBe('Completed');
    expect(eventStatusLabel('archived')).toBe('Archived');
  });
});

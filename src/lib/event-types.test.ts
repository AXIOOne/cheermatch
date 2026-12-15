import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EVENT_TYPE,
  EVENT_TYPES,
  EVENT_TYPE_VALUES,
  eventTypeLabel,
} from './event-types';

describe('event types', () => {
  it('offers the cheer/dance capture options plus a test-only event', () => {
    expect(EVENT_TYPES.map((t) => t.label)).toEqual([
      'Cheer Event - Capture + Score',
      'Cheer Event - Capture Only',
      'Dance Event - Capture + Score',
      'Dance Event - Capture Only',
      'Test Only Event',
    ]);
  });

  it('keeps every value unique and paired with its own label', () => {
    expect(new Set(EVENT_TYPE_VALUES).size).toBe(5);
    expect(eventTypeLabel('cheer_capture_score')).toBe('Cheer Event - Capture + Score');
    expect(eventTypeLabel('cheer_capture_only')).toBe('Cheer Event - Capture Only');
    expect(eventTypeLabel('dance_capture_score')).toBe('Dance Event - Capture + Score');
    expect(eventTypeLabel('dance_capture_only')).toBe('Dance Event - Capture Only');
    expect(eventTypeLabel('test_only')).toBe('Test Only Event');
  });

  it('falls back to a dash for unknown or missing values', () => {
    expect(eventTypeLabel(null)).toBe('—');
    expect(eventTypeLabel(undefined)).toBe('—');
    expect(eventTypeLabel('something_else')).toBe('—');
  });

  it('defaults to a cheer capture + score event', () => {
    expect(DEFAULT_EVENT_TYPE).toBe('cheer_capture_score');
    expect(EVENT_TYPE_VALUES).toContain(DEFAULT_EVENT_TYPE);
  });
});

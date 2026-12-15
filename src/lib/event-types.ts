// The event classifications an administrator picks when creating or editing an event.
// Values are stored on public.events.event_type.

export const EVENT_TYPES = [
  { value: 'cheer_capture_score', label: 'Cheer Event - Capture + Score' },
  { value: 'cheer_capture_only', label: 'Cheer Event - Capture Only' },
  { value: 'dance_capture_score', label: 'Dance Event - Capture + Score' },
  { value: 'dance_capture_only', label: 'Dance Event - Capture Only' },
  { value: 'test_only', label: 'Test Only Event' },
] as const;

export type EventType = (typeof EVENT_TYPES)[number]['value'];

// Non-empty tuple form so zod can build an enum from it.
export const EVENT_TYPE_VALUES = EVENT_TYPES.map((t) => t.value) as [
  EventType,
  ...EventType[],
];

export const DEFAULT_EVENT_TYPE: EventType = 'cheer_capture_score';

export const eventTypeLabel = (value: string | null | undefined): string =>
  EVENT_TYPES.find((t) => t.value === value)?.label ?? '—';

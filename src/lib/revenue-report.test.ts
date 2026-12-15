import { describe, expect, it } from 'vitest';
import { handleRevenueReport, validateEvents, REVENUE_LIMITS } from '../../supabase/functions/revenue-report/handler';

const token = 'a'.repeat(40);
const event = (over: Record<string, unknown> = {}) => ({
  id: 'e1', name: 'Event', startDate: '2026-12-01', season: '1', eventType: 'cheer_capture_only',
  status: 'open_for_scoring',
  submittedTeams: 3, monthlyCounts: [{ month: '2026-11', count: 1 }, { month: '2026-12', count: 2 }], ...over,
});
const call = (auth: string | null, rows: unknown = [event()], method = 'GET', configured: string | undefined = token) => {
  let loaded = false;
  return handleRevenueReport(method, auth, { token: configured, load: async () => { loaded = true; return rows; }, now: () => new Date('2026-12-15T16:00:00Z') })
    .then(result => ({ ...result, loaded }));
};

describe('revenue report credentials', () => {
  it('rejects missing, malformed and wrong credentials with 401 before reading data', async () => {
    for (const auth of [null, '', token, `Basic ${token}`, `Bearer ${token}x`, `Bearer ${'b'.repeat(40)}`]) {
      const result = await call(auth);
      expect(result.status).toBe(401);
      expect(result.loaded).toBe(false);
      expect(result.body).toEqual({ error: 'unauthorized' });
    }
  });
  it('fails closed when the secret is missing or too short, even for a matching header', async () => {
    const unset = await handleRevenueReport('GET', `Bearer ${token}`, { token: undefined, load: async () => [event()] });
    expect(unset.status).toBe(503);
    expect((await call('Bearer ', [event()], 'GET', '')).status).toBe(503);
    const short = await call('Bearer short', [event()], 'GET', 'short');
    expect(short.status).toBe(503);
    expect(short.loaded).toBe(false);
  });
  it('returns the report for the correct credential', async () => {
    const result = await call(`Bearer ${token}`);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ version: 1, complete: true, generatedAt: '2026-12-15T16:00:00.000Z', events: [event()] });
  });
  it('allows only GET', async () => {
    expect((await call(`Bearer ${token}`, [event()], 'POST')).status).toBe(405);
  });
});

describe('revenue report contents', () => {
  it('keeps zero-submission events with an empty month list', () => {
    expect(validateEvents([event({ submittedTeams: 0, monthlyCounts: [] })])).toEqual({ events: [event({ submittedTeams: 0, monthlyCounts: [] })] });
  });
  it('passes event types through unchanged, including test events', () => {
    const checked = validateEvents([event({ eventType: 'test_only' })]) as any;
    expect(checked.events[0].eventType).toBe('test_only');
  });
  it.each(['open_for_scoring', 'completed', 'archived'])('preserves %s in the response without changing counts or inferring it from dates', async (status) => {
    const rows = [event({ status, startDate: '2099-12-01' })];
    const result = await call(`Bearer ${token}`, rows);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ version: 1, complete: true, generatedAt: '2026-12-15T16:00:00.000Z', events: rows });
  });
  it.each([undefined, null, '', 42])('rejects an invalid status (%s) rather than returning a partial report', async (status) => {
    const result = await call(`Bearer ${token}`, [event({ status })]);
    expect(result.status).toBe(500);
    expect(result.body.complete).toBe(false);
    expect(result.body.error).toBe('invalid_event_status');
    expect(result.body.events).toBeUndefined();
  });
  it('drops any field that is not part of the agreed format', () => {
    const checked = validateEvents([event({ coach_email: 'x@y.z', video_url: 'https://v' })]) as any;
    expect(Object.keys(checked.events[0]).sort()).toEqual(['eventType', 'id', 'monthlyCounts', 'name', 'season', 'startDate', 'status', 'submittedTeams']);
  });
  it('never marks an inconsistent result complete', async () => {
    const bad = [
      [event({ submittedTeams: 4 })],
      [event(), event()],
      [event({ submittedTeams: 2, monthlyCounts: [{ month: '2026-11', count: 1 }, { month: '2026-11', count: 1 }] })],
      [event({ monthlyCounts: Array.from({ length: REVENUE_LIMITS.monthsPerEvent + 1 }, (_, i) => ({ month: `${2000 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, count: 1 })), submittedTeams: REVENUE_LIMITS.monthsPerEvent + 1 })],
      { not: 'a list' },
    ];
    for (const rows of bad) {
      const result = await call(`Bearer ${token}`, rows);
      expect(result.status).toBe(500);
      expect(result.body.complete).toBe(false);
      expect(result.body.events).toBeUndefined();
    }
  });
  it('reports a failed read instead of an empty report', async () => {
    const result = await handleRevenueReport('GET', `Bearer ${token}`, { token, load: async () => { throw new Error('db'); } });
    expect(result.status).toBe(500);
    expect(result.body.complete).toBe(false);
  });
});

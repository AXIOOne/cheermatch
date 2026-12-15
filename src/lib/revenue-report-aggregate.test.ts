import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { handleRevenueReport, type RevenueEvent } from '../../supabase/functions/revenue-report/handler';

it('adds stored statuses to the atomic SQL aggregate and handler response while preserving every original field and count', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE public.events (id text, name text, start_date date, season_id integer, event_type text, status text);
      CREATE TABLE public.video_submissions (event_id text, team_id text, submitted_at timestamptz, brightcove_video_id text, video_url text, status text, archived_at timestamptz);
      INSERT INTO public.events VALUES
        ('e1', 'Scoring', '2026-12-01', 1, 'cheer_capture_score', 'open_for_scoring'),
        ('e2', 'Completed', '2099-12-01', 1, 'dance_capture_score', 'completed'),
        ('e3', 'Archived', '2026-01-01', 1, 'test_only', 'archived'),
        ('e4', 'Empty archived', '2026-01-02', 1, 'cheer_capture_only', 'archived');
      INSERT INTO public.video_submissions VALUES
        ('e1', 't1', '2026-11-30T23:59:59Z', 'v1', NULL, 'approved', NULL),
        ('e1', 't1', '2026-12-01T00:00:01Z', 'v2', NULL, 'ready', NULL),
        ('e1', 't2', '2026-12-01T00:00:00Z', 'v3', NULL, 'approved', NULL),
        ('e1', 't3', '2026-12-02T00:00:00Z', 'v4', NULL, 'denied', NULL),
        ('e1', 'placeholder', '2026-12-02T00:00:00Z', NULL, NULL, 'pending', NULL),
        ('e2', 't4', '2026-12-03T00:00:00Z', 'v5', NULL, 'complete', NULL),
        ('e3', 't5', '2026-12-04T00:00:00Z', NULL, 'https://example.test/video', 'approved', '2026-12-05T00:00:00Z');
    `);
    await db.exec(readFileSync('drizzle/migrations/0020_revenue_report_events.sql', 'utf8'));
    const before = (await db.query<{ events: Omit<RevenueEvent, 'status'>[] }>('SELECT public.revenue_report_events() AS events')).rows[0].events;
    await db.exec(readFileSync('drizzle/migrations/0021_revenue_report_event_status.sql', 'utf8'));
    const after = (await db.query<{ events: RevenueEvent[] }>('SELECT public.revenue_report_events() AS events')).rows[0].events;
    expect(after.map(({ status, ...original }) => original)).toEqual(before);
    expect(Object.fromEntries(after.map(e => [e.id, [e.status, e.submittedTeams, e.monthlyCounts]]))).toEqual({
      e1: ['open_for_scoring', 3, [{ month: '2026-11', count: 1 }, { month: '2026-12', count: 2 }]],
      e2: ['completed', 1, [{ month: '2026-12', count: 1 }]],
      e3: ['archived', 1, [{ month: '2026-12', count: 1 }]],
      e4: ['archived', 0, []],
    });
    const token = 'fixture-only-token'.repeat(3);
    let loads = 0;
    const result = await handleRevenueReport('GET', `Bearer ${token}`, {
      token, now: () => new Date('2026-12-15T17:29:00Z'),
      load: async () => { loads++; return after; },
    });
    expect(loads).toBe(1);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ version: 1, complete: true, generatedAt: '2026-12-15T17:29:00.000Z', events: after });
  } finally { await db.close(); }
}, 20_000);
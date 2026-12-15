// Pure request handling for the revenue-reporting endpoint (no Deno APIs, so it is unit-testable).
// Aggregation itself happens in one SQL statement: public.revenue_report_events().

export const REVENUE_LIMITS = { events: 10_000, monthsPerEvent: 120, bytes: 5 * 1024 * 1024 };
export const MIN_TOKEN_LENGTH = 32;

export interface RevenueEvent {
  id: string; name: string; startDate: string; season: string; eventType: string; status: string;
  submittedTeams: number; monthlyCounts: { month: string; count: number }[];
}
export interface HandlerResult { status: number; body: Record<string, unknown>; }
export interface HandlerDeps { token: string | undefined; load: () => Promise<unknown>; now?: () => Date; }

const digest = async (value: string) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));

/** Constant-time comparison of the bearer credential against the configured secret. */
export async function bearerMatches(header: string | null, token: string): Promise<boolean> {
  const match = /^Bearer (.+)$/.exec(header ?? '');
  if (!match) return false;
  const [a, b] = await Promise.all([digest(match[1]), digest(token)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Validates the aggregate rows; returns a reason instead of a partial report. */
export function validateEvents(rows: unknown): { events: RevenueEvent[] } | { error: string } {
  if (!Array.isArray(rows)) return { error: 'invalid_source' };
  if (rows.length > REVENUE_LIMITS.events) return { error: 'limit_exceeded_events' };
  const ids = new Set<string>();
  const events: RevenueEvent[] = [];
  for (const row of rows as any[]) {
    const id = typeof row?.id === 'string' ? row.id : '';
    if (!id || ids.has(id)) return { error: 'invalid_event_id' };
    ids.add(id);
    const months = Array.isArray(row.monthlyCounts) ? row.monthlyCounts : null;
    if (!months) return { error: 'invalid_monthly_counts' };
    if (months.length > REVENUE_LIMITS.monthsPerEvent) return { error: 'limit_exceeded_months' };
    const seen = new Set<string>();
    let sum = 0;
    const monthlyCounts: RevenueEvent['monthlyCounts'] = [];
    for (const m of months) {
      if (typeof m?.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(m.month) || seen.has(m.month)) return { error: 'invalid_month' };
      if (!Number.isInteger(m.count) || m.count < 1) return { error: 'invalid_month_count' };
      seen.add(m.month);
      sum += m.count;
      monthlyCounts.push({ month: m.month, count: m.count });
    }
    if (!Number.isInteger(row.submittedTeams) || row.submittedTeams !== sum) return { error: 'count_mismatch' };
    if (typeof row.startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.startDate)) return { error: 'invalid_start_date' };
    if (typeof row.eventType !== 'string' || !row.eventType || typeof row.season !== 'string') return { error: 'invalid_event_fields' };
    if (typeof row.status !== 'string' || !row.status) return { error: 'invalid_event_status' };
    events.push({
      id, name: String(row.name ?? ''), startDate: row.startDate, season: row.season,
      eventType: row.eventType, status: row.status, submittedTeams: sum, monthlyCounts,
    });
  }
  return { events };
}

export async function handleRevenueReport(
  method: string, authorization: string | null, deps: HandlerDeps,
): Promise<HandlerResult> {
  // Fail closed: no usable secret means nobody gets data.
  if (!deps.token || deps.token.length < MIN_TOKEN_LENGTH) return { status: 503, body: { error: 'not_configured' } };
  if (!(await bearerMatches(authorization, deps.token))) return { status: 401, body: { error: 'unauthorized' } };
  if (method !== 'GET') return { status: 405, body: { error: 'method_not_allowed' } };

  const generatedAt = (deps.now?.() ?? new Date()).toISOString();
  let rows: unknown;
  try { rows = await deps.load(); } catch { return { status: 500, body: { version: 1, complete: false, generatedAt, error: 'source_unavailable' } }; }
  const checked = validateEvents(rows);
  if ('error' in checked) return { status: 500, body: { version: 1, complete: false, generatedAt, error: checked.error } };
  const body = { version: 1, complete: true, generatedAt, events: checked.events };
  if (new TextEncoder().encode(JSON.stringify(body)).length > REVENUE_LIMITS.bytes) {
    return { status: 500, body: { version: 1, complete: false, generatedAt, error: 'limit_exceeded_bytes' } };
  }
  return { status: 200, body };
}

import { describe, expect, it } from 'vitest';
import { fetchJudgePanelScoreStatuses } from './judge-panel-score-status';

function service(rows: any[], cap = 500, failAt?: number) {
  const requests: { from: number; to: number; submissionId?: string }[] = [];
  const client = {
    rpc: (name: string) => {
      expect(name).toBe('judge_panel_score_status');
      let submissionId: string | undefined;
      const query = {
        eq: (column: string, value: string) => { expect(column).toBe('submission_id'); submissionId = value; return query; },
        order: () => query,
        range: async (from: number, to: number) => {
          requests.push({ from, to, submissionId });
          if (from === failAt) return { data: null, error: new Error('connection failed') };
          const filtered = submissionId ? rows.filter(r => r.submission_id === submissionId) : rows;
          return { data: filtered.slice(from, Math.min(to + 1, from + cap)), error: null };
        },
      };
      return query;
    },
  };
  return { client, requests };
}

const row = (id: string) => ({ submission_id: id, panel_id: 'SD', judge_user_id: 'Heather', status: 'submitted' });

describe('judge panel status loading', () => {
  it('includes submitted SD scores beyond the first 1,000 statuses', async () => {
    const rows = Array.from({ length: 1201 }, (_, i) => row(String(i)));
    rows.push(row('Ralston Valley'));
    const { client } = service(rows);
    expect(await fetchJudgePanelScoreStatuses(client)).toEqual(rows);
  });
  it('continues after short pages imposed by a lower service cap', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => row(String(i)));
    const { client, requests } = service(rows, 3);
    expect(await fetchJudgePanelScoreStatuses(client)).toEqual(rows);
    expect(requests.map(r => r.from)).toEqual([0, 3, 6, 7]);
  });
  it('restricts the scoring-screen lock lookup to its submission', async () => {
    const { client, requests } = service([row('Other'), row('Ralston Valley')]);
    expect(await fetchJudgePanelScoreStatuses(client, 'Ralston Valley')).toEqual([row('Ralston Valley')]);
    expect(requests.every(r => r.submissionId === 'Ralston Valley')).toBe(true);
  });
  it('rejects a failed later page instead of returning incomplete statuses', async () => {
    const { client } = service([row('1'), row('2')], 1, 1);
    await expect(fetchJudgePanelScoreStatuses(client)).rejects.toThrow('connection failed');
  });
});
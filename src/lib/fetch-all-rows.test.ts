import { describe, expect, it } from 'vitest';
import { fetchAllRows, fetchAllRowsForIds } from './fetch-all-rows';

const capped = (rows: any[], cap: number) => async (from: number, to: number) =>
  ({ data: rows.slice(from, Math.min(to + 1, from + cap)), error: null });

describe('reading lists longer than one response', () => {
  it('returns every submitted score of a 1,454-score event, not the first 1,000', async () => {
    const scores = Array.from({ length: 1454 }, (_, i) => ({ id: i }));
    expect(await fetchAllRows(capped(scores, 1000))).toEqual(scores);
  });
  it('keeps reading when the service returns fewer rows than asked for', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ id: i }));
    expect(await fetchAllRows(capped(rows, 3))).toEqual(rows);
  });
  it('fails instead of returning a partial list when a later page errors', async () => {
    const page = async (from: number) => from === 0
      ? { data: Array.from({ length: 500 }, (_, i) => ({ id: i })), error: null }
      : { data: null, error: new Error('connection failed') };
    await expect(fetchAllRows(page)).rejects.toThrow('connection failed');
  });
  it('reads all scores for 377 submissions in id groups, each to its last page', async () => {
    const ids = Array.from({ length: 377 }, (_, i) => `s${i}`);
    const scores = ids.flatMap((submission_id) => [0, 1, 2, 3].map((p) => ({ submission_id, p })));
    const groups: number[] = [];
    const rows = await fetchAllRowsForIds(ids, async (group, from, to) => {
      if (from === 0) groups.push(group.length);
      const matching = scores.filter((s) => group.includes(s.submission_id));
      return { data: matching.slice(from, Math.min(to + 1, from + 150)), error: null };
    });
    expect(rows).toHaveLength(377 * 4);
    expect(groups).toEqual([100, 100, 100, 77]);
  });
});

describe('exact counts', () => {
  it('stops without an extra request once the counted rows have arrived', async () => {
    const rows = Array.from({ length: 720 }, (_, i) => ({ id: i }));
    const starts: number[] = [];
    const result = await fetchAllRows(async (from, to) => {
      starts.push(from);
      return { data: rows.slice(from, to + 1), error: null, count: rows.length };
    });
    expect(result).toEqual(rows);
    expect(starts).toEqual([0, 500]);
  });
});

import { describe, expect, it } from 'vitest';
import { chunkCoachIds, COACH_QUERY_BATCH_SIZE } from './coach-options';

describe('coach option profile batches', () => {
  it('loads every coach when the account list exceeds one request', () => {
    const ids = Array.from({ length: 769 }, (_, index) => `coach-${index}`);

    const chunks = chunkCoachIds(ids);

    expect(chunks).toHaveLength(8);
    expect(chunks.flat()).toEqual(ids);
    expect(chunks.every((chunk) => chunk.length <= COACH_QUERY_BATCH_SIZE)).toBe(true);
  });

  it('keeps a partial final batch', () => {
    expect(chunkCoachIds(['a', 'b', 'c']).map((chunk) => chunk.length)).toEqual([3]);
    expect(chunkCoachIds(Array.from({ length: 101 }, (_, index) => String(index))).map((chunk) => chunk.length)).toEqual([100, 1]);
  });

  it('does not create an empty profile request', () => {
    expect(chunkCoachIds([])).toEqual([]);
  });
});

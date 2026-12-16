import { describe, expect, it } from 'vitest';
import { canSendAccuscoreScoresheet } from './accuscore-scoresheet';

describe('AccuScore scoresheet sending', () => {
  it('requires submitted and reviewed scores', () => {
    expect(canSendAccuscoreScoresheet(false, true, 'sent', false)).toBe(false);
    expect(canSendAccuscoreScoresheet(true, true, 'sent', false)).toBe(true);
  });
  it('allows a reviewed updated sheet even after prior delivery', () => {
    expect(canSendAccuscoreScoresheet(true, true, 'delivered', false)).toBe(true);
  });
  it('blocks concurrent or unconfirmed sends', () => {
    expect(canSendAccuscoreScoresheet(true, true, 'sending', false)).toBe(false);
    expect(canSendAccuscoreScoresheet(true, true, 'unknown', false)).toBe(false);
    expect(canSendAccuscoreScoresheet(true, true, 'failed', true)).toBe(false);
  });
  it('releases an interrupted send for one deliberate resend, but never while busy or unreviewed', () => {
    expect(canSendAccuscoreScoresheet(true, true, 'unknown', false, true)).toBe(true);
    expect(canSendAccuscoreScoresheet(true, true, 'sending', false, true)).toBe(true);
    expect(canSendAccuscoreScoresheet(true, true, 'unknown', true, true)).toBe(false);
    expect(canSendAccuscoreScoresheet(false, true, 'unknown', false, true)).toBe(false);
  });
  it('fails closed while delivery status is unavailable', () => {
    expect(canSendAccuscoreScoresheet(true, false, undefined, false)).toBe(false);
  });
});
import { describe, expect, it } from 'vitest';
import { isFieldVisibleToJudge } from './scoring';

const field = (...panels: string[]) => ({ panel_links: panels.map((panel_abbreviation) => ({ panel_abbreviation })) });
const scope = (panel: string, sectionId: string) => ({
  allPanels: false,
  sectionIds: new Set([sectionId]),
  panelAbbrevs: new Set([panel]),
});

describe('isFieldVisibleToJudge', () => {
  const routineCreativity = field('B1', 'OV', 'T1');

  it.each(['T1', 'B1'])('shows Overall criteria tagged %s to that section-assigned judge', (panel) => {
    expect(isFieldVisibleToJudge(routineCreativity, 'sec-ov', scope(panel, `sec-${panel}`))).toBe(true);
  });

  it('hides Overall criteria from panels they are not tagged with', () => {
    expect(isFieldVisibleToJudge(routineCreativity, 'sec-ov', scope('T2', 'sec-T2'))).toBe(false);
    expect(isFieldVisibleToJudge(routineCreativity, 'sec-ov', scope('B2', 'sec-B2'))).toBe(false);
  });

  it('shows every field in the assigned section regardless of tags', () => {
    expect(isFieldVisibleToJudge(field('OV'), 'sec-T1', scope('T1', 'sec-T1'))).toBe(true);
  });

  it('shows untagged and ALL fields to any assigned judge, and nothing to an unassigned one', () => {
    expect(isFieldVisibleToJudge(field(), 'sec-ov', scope('T2', 'sec-T2'))).toBe(true);
    expect(isFieldVisibleToJudge(field('ALL'), 'sec-ov', scope('T2', 'sec-T2'))).toBe(true);
    const none = { allPanels: false, sectionIds: new Set<string>(), panelAbbrevs: new Set<string>() };
    expect(isFieldVisibleToJudge(field(), 'sec-ov', none)).toBe(false);
    expect(isFieldVisibleToJudge(routineCreativity, 'sec-ov', none)).toBe(false);
  });
});

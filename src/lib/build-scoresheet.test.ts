import { describe, expect, it } from 'vitest';
import { buildScoresheet } from './build-scoresheet';
import { buildScoresheet as buildEmailScoresheet } from '../../supabase/functions/_shared/build-scoresheet';

const baseInput = {
  team_name: 'Team',
  gym_name: 'Gym',
  division_name: null,
  level_name: null,
  event_name: 'Event',
  accuscore_end_at: null,
  fields: [],
  show_comments: true,
  deduction_catalog: [
    { id: 'd1', name: 'Athlete Fall', points: -1, display_order: 1 },
  ],
};

const j2Score = {
  deductions: 0,
  comments: 'Execution: work on arabesque flexibility',
  judge_label: 'J2',
  panel_name: 'Execution',
  panel_abbreviation: 'J2',
  deduction_items: [],
  details: [],
};

describe.each([
  ['downloaded PDF', buildScoresheet],
  ['emailed PDF', buildEmailScoresheet],
])('%s safety/deduction comments', (_name, buildScoresheet) => {
  it('leaves safety comments empty when no SD score is submitted (Notre Dame Prep case)', () => {
    const sheet = buildScoresheet({ ...baseInput, submitted_scores: [j2Score] as any });
    expect(sheet.safety_comments).toBe('');
    expect(sheet.deduction_report.total).toBe(0);
    expect(sheet.deduction_report.rows[0].occurrences).toBe(0);
  });

  it('uses the SD panel score for safety comments and deductions when present', () => {
    const sdScore = {
      deductions: 2,
      comments: 'Two athlete falls in pyramid',
      judge_label: 'SD',
      panel_name: 'Safety & Deductions',
      panel_abbreviation: 'SD',
      deduction_items: [{ deduction_type_id: 'd1', count: 2, warnings: 0 }],
      details: [],
    };
    const sheet = buildScoresheet({ ...baseInput, submitted_scores: [j2Score, sdScore] as any });
    expect(sheet.safety_comments).toBe('Two athlete falls in pyramid');
    expect(sheet.deduction_report.total).toBe(2);
  });

  it('still lists all judges comments separately', () => {
    const sheet = buildScoresheet({ ...baseInput, submitted_scores: [j2Score] as any });
    expect(sheet.judge_comments).toEqual([
      { judge_label: 'J2', comments: 'Execution: work on arabesque flexibility' },
    ]);
  });

  it.each([
    { panel_abbreviation: 'SD', panel_name: 'Safety & Deductions' },
    { panel_abbreviation: null, panel_name: 'Safety' },
    { panel_abbreviation: null, panel_name: 'Deductions' },
  ])('keeps safety/deduction feedback out of other panel comments: %j', (panel) => {
    const sheet = buildScoresheet({
      ...baseInput,
      submitted_scores: [j2Score, {
        ...panel,
        deductions: 2,
        details: [],
        judge_label: 'Safety judge',
        comments: 'Two athlete falls in pyramid',
        deduction_items: [{ deduction_type_id: 'd1', count: 2, warnings: 0 }],
      }],
    });
    expect(sheet.judge_comments).toEqual([
      { judge_label: 'J2', comments: 'Execution: work on arabesque flexibility' },
    ]);
    expect(sheet.safety_comments).toBe('Two athlete falls in pyramid');
    expect(sheet.deduction_report.total).toBe(2);
  });
});

describe.each([
  ['downloaded PDF', buildScoresheet],
  ['emailed PDF', buildEmailScoresheet],
])('%s category pairing', (_name, buildScoresheet) => {
  it('combines Pyramid difficulty and execution into one scoresheet row', () => {
    const sheet = buildScoresheet({
      ...baseInput,
      fields: [
        {
          id: 'pyramid-difficulty', name: 'Pyramid', section_id: 'b1',
          section_order: 0, field_order: 3, score_type: 'difficulty', max_points: 10,
        },
        {
          id: 'pyramid-execution', name: 'Pyramid', section_id: 'b2',
          section_order: 1, field_order: 1, score_type: 'execution', max_points: 10,
        },
      ] as any,
      submitted_scores: [{
        ...j2Score,
        details: [
          { field_id: 'pyramid-difficulty', points: 8.5 },
          { field_id: 'pyramid-execution', points: 9 },
        ],
      }] as any,
    });

    expect(sheet.rows).toEqual([{
      name: 'Pyramid', max_value: 20, difficulty: 8.5, execution: 9, score: 17.5,
    }]);
    expect(sheet.total_max).toBe(20);
    expect(sheet.raw_score).toBe(17.5);
  });
});

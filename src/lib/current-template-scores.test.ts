import { describe, expect, it } from 'vitest';
import { currentTemplateId, currentTemplateDetails, currentTemplateDeductions } from '../../supabase/functions/_shared/current-template-scores';
import { buildScoresheet } from './build-scoresheet';
import { buildScoresheet as buildEmailSheet } from '../../supabase/functions/_shared/build-scoresheet';

const field = (id: string, name: string, score_type: 'difficulty' | 'execution', max_points: number) => ({
  id, name, score_type, max_points, section_id: score_type, section_name: score_type,
  section_order: 0, field_order: 0,
});
const detail = (id: string, name: string, score_type: string, points: number) => ({ points, field: { id, name, score_type } });
const fields = [field('jumps-d', 'Jumps', 'difficulty', 2.5), field('jumps-e', 'Jumps', 'execution', 2)];

describe('current division scoresheet projection', () => {
  it('chooses the current discipline template, not a stored judge template', () => {
    expect(currentTemplateId({ scoring_template_id: 'old', discipline_links: [{ discipline: 'cheer', scoring_template_id: 'prep' }] }, 'cheer')).toBe('prep');
    expect(currentTemplateId({ scoring_template_id: 'prep' })).toBe('prep');
  });

  it('matches old fields by criterion and score type without adding old-only criteria', () => {
    expect(currentTemplateDetails([
      detail('old-jumps', 'Jumps', 'difficulty', 2),
      detail('old-participation', 'Running Tumbling Max Participation', 'difficulty', 0.5),
    ], fields)).toEqual([{ field_id: 'jumps-d', points: 2 }]);
  });

  it.each([false, true])('prefers the current entry when a judge saved both templates (reverse=%s)', reverse => {
    const details = [detail('old-jumps', 'Jumps', 'difficulty', 1.5), detail('jumps-d', 'Jumps', 'difficulty', 2)];
    expect(currentTemplateDetails(reverse ? details.reverse() : details, fields)).toEqual([{ field_id: 'jumps-d', points: 2 }]);
  });

  it('applies overrides using the original saved field ID before matching', () => {
    expect(currentTemplateDetails([detail('old-jumps', 'Jumps', 'difficulty', 1)], fields, { 'old-jumps': 2 })).toEqual([{ field_id: 'jumps-d', points: 2 }]);
  });

  it('does not let conflicting historical copies block an exact current entry', () => {
    expect(currentTemplateDetails([
      detail('old1', 'Jumps', 'difficulty', 1), detail('old2', 'Jumps', 'difficulty', 1.5),
      detail('jumps-d', 'Jumps', 'difficulty', 2),
    ], fields)).toEqual([{ field_id: 'jumps-d', points: 2 }]);
  });

  it('fails rather than guessing between conflicting historical entries', () => {
    expect(() => currentTemplateDetails([detail('old1', 'Jumps', 'difficulty', 1), detail('old2', 'Jumps', 'difficulty', 2)], fields)).toThrow('Conflicting historical scores');
  });

  it('uses section identity if the current template repeats a name and type', () => {
    expect(currentTemplateDetails([{ points: 2, field: { id: 'old', name: 'Jumps', score_type: 'difficulty', section: { name: 'difficulty' } } }], [
      ...fields, { ...fields[0], id: 'other', section_name: 'other' },
    ])).toEqual([{ field_id: 'jumps-d', points: 2 }]);
  });

  it('retains historical safety deductions by corresponding current deduction name', () => {
    const items = currentTemplateDeductions([{ deduction_type_id: 'old-fall', count: 2, warnings: 1, deduction_type: { name: 'Athlete Fall' } }], [{ id: 'fall', name: 'Athlete Fall' }]);
    expect(items).toEqual([{ deduction_type_id: 'fall', count: 2, warnings: 1 }]);
    expect(() => currentTemplateDeductions([{ deduction_type_id: 'unknown', count: 1, warnings: 0 }], [])).toThrow('saved deduction is missing');
  });

  it('download and email use identical current criteria, maximums and saved values', () => {
    const input = {
      team_name: 'Team', event_name: 'Event', fields,
      submitted_scores: [
        { deductions: 0, details: currentTemplateDetails([detail('jumps-d', 'Jumps', 'difficulty', 2)], fields) },
        { deductions: 0, details: currentTemplateDetails([detail('old-jumps-e', 'Jumps', 'execution', 1.3)], fields) },
      ],
    };
    const sheet = buildScoresheet(input);
    expect(buildEmailSheet(input)).toEqual(sheet);
    expect(sheet.rows).toEqual([{ name: 'Jumps', max_value: 4.5, difficulty: 2, execution: 1.3, score: 3.3 }]);
    expect(sheet.total_max).toBe(4.5);
    expect(sheet.perfection).toBe(73.33);
  });

});

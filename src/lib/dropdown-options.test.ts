import { describe, expect, it } from 'vitest';
import { dropdownOptionPoints, findDropdownOptionByPoints, resolveSelectedDropdownOption } from './dropdown-options';

const legacyTumblingOptions = [
  { id: 'none', label: '0.0', value: 0 },
  { id: 'low', label: '0.5', value: 1.5 },
  { id: 'medium', label: '1.0', value: 2 },
  { id: 'high', label: '1.5', value: 2.5 },
];

const correctedTumblingOptions = legacyTumblingOptions.map((option) => ({
  ...option,
  value: Number(option.label),
}));

describe('dropdown option points and saved selections', () => {
  it('never shows a choice whose points differ from the saved points', () => {
    // Saved 2.5 with the 1.5 choice linked: 1.5 must not appear selected.
    expect(resolveSelectedDropdownOption(correctedTumblingOptions, 2.5, 'high')).toBeUndefined();
  });

  it('shows the choice matching the saved points when the linked choice disagrees', () => {
    expect(resolveSelectedDropdownOption(correctedTumblingOptions, 1, 'high')?.label).toBe('1.0');
  });

  it('keeps the linked choice when its points equal the saved points', () => {
    const tied = [{ id: 'a', label: 'Most', value: 0.5 }, { id: 'b', label: 'Majority', value: 0.5 }];
    expect(resolveSelectedDropdownOption(tied, 0.5, 'b')?.id).toBe('b');
    expect(resolveSelectedDropdownOption(correctedTumblingOptions, 1.5, 'high')?.label).toBe('1.5');
  });

  it.each([
    ['0.0', 0],
    ['0.5', 1.5],
    ['1.0', 2],
    ['1.5', 2.5],
  ])('awards the numeric label %s instead of legacy stored value %s', (label, value) => {
    expect(dropdownOptionPoints({ label, value })).toBe(Number(label));
  });

  it('keeps zero-valued numeric Stunts choices awarding their displayed points', () => {
    expect(dropdownOptionPoints({ label: '8.5', value: 0 })).toBe(8.5);
    expect(findDropdownOptionByPoints([{ id: 'stunt', label: '8.5', value: 0 }], 8.5)?.id).toBe('stunt');
  });

  it('keeps descriptive choices on their configured values', () => {
    expect(dropdownOptionPoints({ label: 'Advanced Skill by MOST', value: 0.3 })).toBe(0.3);
  });

  it('leaves an unmatched historical admin value available for the saved-score label', () => {
    expect(findDropdownOptionByPoints(legacyTumblingOptions, 1.2)).toBeUndefined();
  });
});

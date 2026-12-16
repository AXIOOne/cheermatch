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

  it('awards every Non-Tumbling Stunts choice its displayed points', () => {
    const labels = ['0', '8.5', '9.0', '9.5', '10.0', '10.5', '11.0'];
    const options = labels.map((label) => ({ id: `stunt-${label}`, label, value: 0 }));

    expect(options.map(dropdownOptionPoints)).toEqual([0, 8.5, 9, 9.5, 10, 10.5, 11]);
    for (const option of options) {
      expect(findDropdownOptionByPoints(options, Number(option.label))?.id).toBe(option.id);
    }
  });

  it('keeps descriptive choices on their configured values', () => {
    expect(dropdownOptionPoints({ label: 'Advanced Skill by MOST', value: 0.3 })).toBe(0.3);
  });

  it('leaves an unmatched historical admin value available for the saved-score label', () => {
    expect(findDropdownOptionByPoints(legacyTumblingOptions, 1.2)).toBeUndefined();
  });
});

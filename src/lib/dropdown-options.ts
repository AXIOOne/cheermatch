export interface DropdownOptionLike {
  id: string;
  label: string;
  value: number | string | null;
}

/**
 * A fully numeric dropdown label is the points shown to the judge. Some legacy
 * All Star options stored a different numeric value, so using that stored value
 * first both awarded the wrong points and hid the original selection after a
 * template correction. Non-numeric labels continue to use their stored value.
 */
export function dropdownOptionPoints(option: Pick<DropdownOptionLike, 'label' | 'value'>): number {
  const label = String(option.label ?? '').trim();
  if (/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(label)) return Number(label);
  return Number(option.value ?? 0);
}

export function findDropdownOptionByPoints<T extends DropdownOptionLike>(
  options: T[],
  points: number | string | null | undefined,
): T | undefined {
  if (points === null || points === undefined || points === '') return undefined;
  const numericPoints = Number(points);
  if (!Number.isFinite(numericPoints)) return undefined;
  return options.find((option) => dropdownOptionPoints(option) === numericPoints);
}

/**
 * The saved points are what every report uses, so the choice shown must award
 * exactly those points. A saved choice whose points differ (for example after
 * an admin override or a template correction) is not shown as selected; the
 * choice matching the points is, or none, so the caller shows the saved score.
 */
export function resolveSelectedDropdownOption<T extends DropdownOptionLike>(
  options: T[],
  points: number | string | null | undefined,
  optionId: string | null | undefined,
): T | undefined {
  const savedSelection = optionId ? options.find((option) => option.id === optionId) : undefined;
  if (savedSelection && (points === null || points === undefined || points === '' || dropdownOptionPoints(savedSelection) === Number(points))) {
    return savedSelection;
  }
  return findDropdownOptionByPoints(options, points);
}

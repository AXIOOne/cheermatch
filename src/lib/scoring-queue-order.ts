/**
 * Ordering for the judge Scoring Queue.
 *
 * Cards are grouped by division (alphabetical) and then sorted alphabetically
 * by team name inside that division, so a judge can work through a division at
 * a time instead of in the order videos happened to be uploaded.
 */

export type ScoringQueueSortSource = {
  submission?: {
    team?: {
      name?: string | null;
      gym_name?: string | null;
      division?: { name?: string | null } | null;
    } | null;
  } | null;
};

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

const compareText = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** Blank values (no division, no team name) sort after everything that has one. */
const comparePossiblyBlank = (a: string, b: string): number => {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return compareText(a, b);
};

export function compareScoringQueueItems(
  a: ScoringQueueSortSource,
  b: ScoringQueueSortSource
): number {
  const byDivision = comparePossiblyBlank(
    text(a.submission?.team?.division?.name),
    text(b.submission?.team?.division?.name)
  );
  if (byDivision !== 0) return byDivision;

  const byTeam = comparePossiblyBlank(
    text(a.submission?.team?.name),
    text(b.submission?.team?.name)
  );
  if (byTeam !== 0) return byTeam;

  return compareText(
    text(a.submission?.team?.gym_name),
    text(b.submission?.team?.gym_name)
  );
}

/**
 * Returns a new array in queue order. Array#sort is stable, so cards that are
 * otherwise identical (a judge's second panel for the same team) keep the order
 * they arrived in.
 */
export function sortScoringQueueItems<T extends ScoringQueueSortSource>(
  items: readonly T[]
): T[] {
  return [...items].sort(compareScoringQueueItems);
}

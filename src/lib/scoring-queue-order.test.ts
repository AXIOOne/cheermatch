import { describe, expect, it } from 'vitest';
import { sortScoringQueueItems } from './scoring-queue-order';

function card(teamName: string, gymName: string, divisionName: string | null) {
  return {
    key: `${divisionName ?? 'none'}|${teamName}`,
    submission: {
      team: {
        name: teamName,
        gym_name: gymName,
        division: divisionName === null ? null : { name: divisionName },
      },
    },
  };
}

const keys = (items: ReturnType<typeof card>[]) => items.map((i) => i.key);

describe('judge scoring queue ordering', () => {
  it('groups by division before team name', () => {
    const sorted = sortScoringQueueItems([
      card('Zephyr', 'Elite', 'Junior Coed'),
      card('Aces', 'Rise', 'Varsity All Girl'),
      card('Bombers', 'Rise', 'Junior Coed'),
    ]);
    expect(keys(sorted)).toEqual([
      'Junior Coed|Bombers',
      'Junior Coed|Zephyr',
      'Varsity All Girl|Aces',
    ]);
  });

  it('sorts teams alphabetically inside a division, ignoring case', () => {
    const sorted = sortScoringQueueItems([
      card('zebra', 'Gym', 'Varsity All Girl'),
      card('Apple', 'Gym', 'Varsity All Girl'),
      card('Mango', 'Gym', 'Varsity All Girl'),
    ]);
    expect(keys(sorted)).toEqual([
      'Varsity All Girl|Apple',
      'Varsity All Girl|Mango',
      'Varsity All Girl|zebra',
    ]);
  });

  it('orders numbered teams 2 before 10', () => {
    const sorted = sortScoringQueueItems([
      card('Squad 10', 'Gym', 'Small Team'),
      card('Squad 2', 'Gym', 'Small Team'),
    ]);
    expect(keys(sorted)).toEqual(['Small Team|Squad 2', 'Small Team|Squad 10']);
  });

  it('puts teams with no division last', () => {
    const sorted = sortScoringQueueItems([
      card('Orphan', 'Gym', null),
      card('Ariel', 'Gym', 'Junior Small'),
    ]);
    expect(keys(sorted)).toEqual(['Junior Small|Ariel', 'none|Orphan']);
  });

  it('keeps two panel cards for the same team together and in arrival order', () => {
    const items = [
      { ...card('Rebels', 'Gym', 'Varsity Coed'), key: 'Rebels:J1' },
      { ...card('Rebels', 'Gym', 'Varsity Coed'), key: 'Rebels:SD' },
      { ...card('Aces', 'Gym', 'Varsity Coed'), key: 'Aces:J1' },
    ];
    const sorted = sortScoringQueueItems(items);
    expect(sorted.map((i) => i.key)).toEqual(['Aces:J1', 'Rebels:J1', 'Rebels:SD']);
  });

  it('does not mutate the incoming list', () => {
    const items = [
      card('Zephyr', 'Elite', 'Junior Coed'),
      card('Aces', 'Rise', 'Junior Coed'),
    ];
    sortScoringQueueItems(items);
    expect(keys(items)).toEqual(['Junior Coed|Zephyr', 'Junior Coed|Aces']);
  });
});

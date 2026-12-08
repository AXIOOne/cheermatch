import { describe, expect, it } from 'vitest';
import { sortScoringQueueItems } from './scoring-queue-order';

function card(teamName: string, gymName: string, divisionName: string | null) {
  return {
    key: `${divisionName ?? 'none'}|${gymName}|${teamName}`,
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
  it('groups by division before gym name', () => {
    const sorted = sortScoringQueueItems([
      card('Zephyr', 'Elite', 'Junior Coed'),
      card('Aces', 'Rise', 'Varsity All Girl'),
      card('Bombers', 'Rise', 'Junior Coed'),
    ]);
    expect(keys(sorted)).toEqual([
      'Junior Coed|Elite|Zephyr',
      'Junior Coed|Rise|Bombers',
      'Varsity All Girl|Rise|Aces',
    ]);
  });

  it('sorts by gym name inside a division, ignoring case', () => {
    const sorted = sortScoringQueueItems([
      card('Team Z', 'zebra gym', 'Varsity All Girl'),
      card('Team A', 'Apple Gym', 'Varsity All Girl'),
      card('Team M', 'Mango Gym', 'Varsity All Girl'),
    ]);
    expect(keys(sorted)).toEqual([
      'Varsity All Girl|Apple Gym|Team A',
      'Varsity All Girl|Mango Gym|Team M',
      'Varsity All Girl|zebra gym|Team Z',
    ]);
  });

  it('orders gyms alphabetically even when team names run the other way', () => {
    const sorted = sortScoringQueueItems([
      card('Aces', 'Summit', 'Small Team'),
      card('Zephyr', 'Apex', 'Small Team'),
    ]);
    expect(keys(sorted)).toEqual([
      'Small Team|Apex|Zephyr',
      'Small Team|Summit|Aces',
    ]);
  });

  it('uses team name to order teams from the same gym', () => {
    const sorted = sortScoringQueueItems([
      card('Squad B', 'Apex', 'Small Team'),
      card('Squad A', 'Apex', 'Small Team'),
    ]);
    expect(keys(sorted)).toEqual([
      'Small Team|Apex|Squad A',
      'Small Team|Apex|Squad B',
    ]);
  });

  it('orders numbered gyms 2 before 10', () => {
    const sorted = sortScoringQueueItems([
      card('Squad', 'Gym 10', 'Small Team'),
      card('Squad', 'Gym 2', 'Small Team'),
    ]);
    expect(keys(sorted)).toEqual(['Small Team|Gym 2|Squad', 'Small Team|Gym 10|Squad']);
  });

  it('puts teams with no division last', () => {
    const sorted = sortScoringQueueItems([
      card('Orphan', 'Gym', null),
      card('Ariel', 'Gym', 'Junior Small'),
    ]);
    expect(keys(sorted)).toEqual(['Junior Small|Gym|Ariel', 'none|Gym|Orphan']);
  });

  it('puts teams with no gym name after named gyms in the same division', () => {
    const sorted = sortScoringQueueItems([
      card('Mystery', '', 'Junior Small'),
      card('Ariel', 'Apex', 'Junior Small'),
    ]);
    expect(keys(sorted)).toEqual([
      'Junior Small|Apex|Ariel',
      'Junior Small||Mystery',
    ]);
  });

  it('keeps two panel cards for the same team together and in arrival order', () => {
    const items = [
      { ...card('Rebels', 'Apex', 'Varsity Coed'), key: 'Rebels:J1' },
      { ...card('Rebels', 'Apex', 'Varsity Coed'), key: 'Rebels:SD' },
      { ...card('Aces', 'Apex', 'Varsity Coed'), key: 'Aces:J1' },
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
    expect(keys(items)).toEqual([
      'Junior Coed|Elite|Zephyr',
      'Junior Coed|Rise|Aces',
    ]);
  });
});

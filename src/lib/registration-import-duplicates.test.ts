import { describe, expect, it } from 'vitest';
import { registrationDuplicateType, registrationTeamKey } from './registration-import-duplicates';

const identity = (teamName = 'Spartans', gymName = 'Cheer Athletics', divisionId = 'division-a') => ({
  teamName,
  gymName,
  divisionId,
});

const keyFor = registrationTeamKey;

describe('registration import duplicate detection', () => {
  it('allows the same team name in different divisions', () => {
    const existing = new Set([keyFor(identity())!]);
    const incoming = keyFor(identity('Spartans', 'Cheer Athletics', 'division-b'));

    expect(registrationDuplicateType(incoming, existing, new Set())).toBeNull();
  });

  it('allows the same team name for different gyms', () => {
    const existing = new Set([keyFor(identity())!]);
    const incoming = keyFor(identity('Spartans', 'Spirit Academy', 'division-a'));

    expect(registrationDuplicateType(incoming, existing, new Set())).toBeNull();
  });

  it('rejects an existing registration with the same team name, gym, and division', () => {
    const incoming = keyFor(identity('  SPARTANS ', ' cheer athletics ', 'division-a'));
    const existing = new Set([keyFor(identity())!]);

    expect(registrationDuplicateType(incoming, existing, new Set())).toBe('existing');
  });

  it('rejects an exact duplicate earlier in the CSV without rejecting its first row', () => {
    const first = keyFor(identity());
    const second = keyFor(identity());

    expect(registrationDuplicateType(first, new Set(), new Set())).toBeNull();
    expect(registrationDuplicateType(second, new Set(), new Set([first!]))).toBe('csv');
  });

  it('does not duplicate-check blank team names', () => {
    expect(registrationTeamKey(identity('   '))).toBeNull();
    expect(registrationDuplicateType(null, new Set(), new Set())).toBeNull();
  });
});

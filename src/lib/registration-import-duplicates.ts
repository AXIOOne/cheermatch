export type RegistrationTeamIdentity = {
  teamName?: string | null;
  gymName?: string | null;
  divisionId?: string | null;
};

const normalize = (value?: string | null) => (value ?? '').trim().toLowerCase();

/**
 * Team names are only unique within a gym and division during registration import.
 * Blank team names retain the existing behavior and are not duplicate-checked.
 */
export function registrationTeamKey(identity: RegistrationTeamIdentity): string | null {
  const teamName = normalize(identity.teamName);
  if (!teamName) return null;

  return JSON.stringify([
    teamName,
    normalize(identity.gymName),
    normalize(identity.divisionId),
  ]);
}

export function registrationDuplicateType(
  key: string | null,
  existingTeams: ReadonlySet<string>,
  earlierCsvRows: ReadonlySet<string>,
): 'existing' | 'csv' | null {
  if (!key) return null;
  if (existingTeams.has(key)) return 'existing';
  if (earlierCsvRows.has(key)) return 'csv';
  return null;
}

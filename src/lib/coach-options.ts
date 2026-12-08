export const COACH_QUERY_BATCH_SIZE = 100;

/** Keep role-to-profile lookups below the request URL size limit. */
export function chunkCoachIds(ids: string[]): string[][] {
  const chunks: string[][] = [];
  for (let start = 0; start < ids.length; start += COACH_QUERY_BATCH_SIZE) {
    chunks.push(ids.slice(start, start + COACH_QUERY_BATCH_SIZE));
  }
  return chunks;
}

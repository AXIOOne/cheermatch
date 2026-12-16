// Status checks update an existing export; starts supply event_id and can create it.
export function exportWriteMode(row: Record<string, unknown>): 'upsert' | 'update' {
  return typeof row.event_id === 'string' ? 'upsert' : 'update';
}
// Dropbox sometimes fails to fetch a video that is available; the same transfer usually works when sent again.
export const MAX_TRANSFER_ATTEMPTS = 3;
export function shouldRetryTransfer(error: unknown, attempt: number): boolean {
  return attempt < MAX_TRANSFER_ATTEMPTS && typeof error === 'string' && error.includes('download_failed');
}

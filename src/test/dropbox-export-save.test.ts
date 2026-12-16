import { describe, expect, it } from 'vitest';
import { exportWriteMode, shouldRetryTransfer } from '../../supabase/functions/_shared/dropbox-export-save';

describe('Dropbox export persistence', () => {
  it('updates completed status without inserting a row missing its required event', () => {
    expect(exportWriteMode({ status: 'completed', error: null })).toBe('update');
  });
  it('updates failed status without inserting a row missing its required event', () => {
    expect(exportWriteMode({ status: 'failed', error: 'download_failed' })).toBe('update');
  });
  it('allows a new export only when its event is supplied', () => {
    expect(exportWriteMode({ event_id: 'event-123', status: 'transferring' })).toBe('upsert');
  });
});
describe('retrying a transfer Dropbox could not fetch', () => {
  it('sends it again on the first and second failure, then stops', () => {
    const error = 'Transfer failed: {".tag":"download_failed"}';
    expect(shouldRetryTransfer(error, 1)).toBe(true);
    expect(shouldRetryTransfer(error, 2)).toBe(true);
    expect(shouldRetryTransfer(error, 3)).toBe(false);
  });
  it('does not resend failures that another attempt cannot fix', () => {
    expect(shouldRetryTransfer('A file with this name already exists in Dropbox.', 1)).toBe(false);
    expect(shouldRetryTransfer(undefined, 1)).toBe(false);
  });
});

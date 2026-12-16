import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { useScoreFormInitialization } from '@/hooks/useScoreFormInitialization';

afterEach(cleanup);
function Form({ scope, ready = true, saved, locked = false }: { scope: string | null; ready?: boolean; saved: string; locked?: boolean }) {
  const [value, setValue] = useState('');
  useScoreFormInitialization(scope, ready, () => setValue(saved));
  return <input aria-label="score draft" value={value} disabled={locked} onChange={e => setValue(e.target.value)} />;
}
describe('scoring form refresh protection', () => {
  it('retains unsaved scores, deductions, selections and comments on same-context refresh', () => {
    const ui = render(<Form scope="judge/team/panel/template/fields" saved="saved draft" />);
    fireEvent.change(screen.getByLabelText('score draft'), { target: { value: '7.5; deduction=1; skill=option2; notes=keep\ncomments' } });
    ui.rerender(<Form scope="judge/team/panel/template/fields" saved="older server draft" />);
    expect(screen.getByLabelText('score draft')).toHaveValue('7.5; deduction=1; skill=option2; notes=keep\ncomments'.replace('\n', ''));
  });
  it('waits for the saved draft before initializing', () => {
    const ui = render(<Form scope="team/panel" ready={false} saved="" />);
    ui.rerender(<Form scope="team/panel" ready saved="8.5" />);
    expect(screen.getByLabelText('score draft')).toHaveValue('8.5');
  });
  it.each(['other-team/panel', 'team/other-panel', 'team/panel/new-template', 'other-judge/team/panel'])('loads fresh state for %s', scope => {
    const ui = render(<Form scope="team/panel" saved="8" />);
    fireEvent.change(screen.getByLabelText('score draft'), { target: { value: '9' } });
    ui.rerender(<Form scope={scope} saved="4" />);
    expect(screen.getByLabelText('score draft')).toHaveValue('4');
  });
  it('still applies a live admin lock without overwriting entered values', () => {
    const ui = render(<Form scope="team/panel" saved="8" />);
    fireEvent.change(screen.getByLabelText('score draft'), { target: { value: '9' } });
    ui.rerender(<Form scope="team/panel" saved="admin score" locked />);
    expect(screen.getByLabelText('score draft')).toBeDisabled();
    expect(screen.getByLabelText('score draft')).toHaveValue('9');
  });
  it('reloads saved values after explicitly closing and reopening the admin dialog', () => {
    const ui = render(<Form scope="team/panel" saved="8" />);
    ui.rerender(<Form scope={null} saved="8" />);
    ui.rerender(<Form scope="team/panel" saved="6" />);
    expect(screen.getByLabelText('score draft')).toHaveValue('6');
  });
  it('reopening after a save waits for the stored score instead of the cached copy', async () => {
    // The dialog's query is switched off while closed, so a save's refresh
    // can leave the pre-save copy in the cache.
    let stored = 'comments before the edit';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function Dialog({ open }: { open: boolean }) {
      const { data, isFetching } = useQuery({
        queryKey: ['submission-all-scores', 'sub'], enabled: open,
        queryFn: async () => { await new Promise(r => setTimeout(r, 20)); return stored; },
      });
      const [value, setValue] = useState('');
      const hydrated = useScoreFormInitialization(open ? 'team/panel' : null, data !== undefined && !isFetching, () => setValue(data!));
      return hydrated ? <input aria-label="comments" value={value} onChange={e => setValue(e.target.value)} /> : <p>loading</p>;
    }
    const tree = (open: boolean) => <QueryClientProvider client={client}><Dialog open={open} /></QueryClientProvider>;
    const ui = render(tree(true));
    await waitFor(() => expect(screen.getByLabelText('comments')).toHaveValue('comments before the edit'));
    stored = 'comments after the edit';
    ui.rerender(tree(false));
    ui.rerender(tree(true));
    await waitFor(() => expect(screen.getByLabelText('comments')).toHaveValue('comments after the edit'));
  });
});

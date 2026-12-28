import { describe, expect, it, vi } from 'vitest';
import { readHistory } from '../revisions';
import { historyPage } from './history-fixtures';

const client = (answer: unknown) => {
  const rpc = vi.fn(async (_name: string, _args: unknown) => answer);
  return { rpc, client: { rpc } as unknown as Parameters<typeof readHistory>[0] };
};

describe('readHistory', () => {
  it('asks for the first page, and for the next with the cursor exactly as the database wrote it', async () => {
    const { rpc, client: c } = client({ data: historyPage([]), error: null });
    await expect(readHistory(c, 't1', 'e1')).resolves.toEqual(historyPage([]));
    await readHistory(c, 't1', 'e1', { at: '2026-12-22T13:58:00.123456+00:00', id: 'q1' });
    expect(rpc.mock.calls).toEqual([
      ['entry_history', { p_tenant_id: 't1', p_entry_id: 'e1', p_before_at: null, p_before_id: null, p_limit: 100 }],
      ['entry_history', { p_tenant_id: 't1', p_entry_id: 'e1', p_before_at: '2026-12-22T13:58:00.123456+00:00', p_before_id: 'q1', p_limit: 100 }],
    ]);
  });

  it('is null for a reader who may not see the entry, and throws a database error with its code only', async () => {
    await expect(readHistory(client({ data: null, error: null }).client, 't1', 'e1')).resolves.toBeNull();
    await expect(readHistory(client({ data: null, error: { code: '57014', message: 'boom' } }).client, 't1', 'e1')).rejects.toThrow(/^entry_history: 57014$/);
  });
});

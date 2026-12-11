// The privileged purge with fake clients (docs-1.0:docs/plans/2026-12-03-trash.md section 3): the session is
// verified first, each id is looked up in api.trash_list under the editor's own session (RLS), and
// only then is the secret-key client created and the purge function called with p_actor = the
// verified user. The real session, RLS and the database's own refusals run in
// purge.integration.test.ts on the local stack.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';
import { purgeTrashed, type PurgeDeps } from '../purge';

const USER = '00000000-0000-4000-8000-0000000000b1';
const TENANT = '00000000-0000-4000-8000-0000000000f1';
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const C = '00000000-0000-4000-8000-0000000000a3';

type Answer = { data?: unknown; error?: { code: string } | null; status?: number };
let user: { id: string } | null;
let trash: Answer;
let rpc: Record<string, Answer>;
let events: string[];
let trashFilters: [string, unknown][];
let rpcCalls: { fn: string; args: unknown }[];
let admin: ReturnType<typeof vi.fn>;

function deps(): PurgeDeps {
  const editor = {
    auth: {
      getUser: async () => {
        events.push('getUser');
        return { data: { user }, error: user ? null : { name: 'AuthSessionMissingError' } };
      },
    },
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      const chain = {
        select: () => chain,
        eq: (c: string, v: unknown) => (filters.push([c, v]), chain),
        in: async (c: string, v: unknown) => {
          filters.push([c, v]);
          events.push(table);
          trashFilters = filters;
          return { data: null, error: null, status: 200, ...trash };
        },
      };
      return chain;
    },
    rpc: () => {
      throw new Error('the editor never calls a purge function');
    },
  } as unknown as SupabaseClient;
  const adminClient = {
    rpc: async (fn: string, args: unknown) => {
      events.push(fn);
      rpcCalls.push({ fn, args });
      return { data: null, error: null, ...rpc[fn] };
    },
  } as unknown as SupabaseClient;
  admin = vi.fn(() => {
    events.push('admin');
    return adminClient;
  });
  return { editor, admin: admin as unknown as () => SupabaseClient };
}

beforeEach(() => {
  user = { id: USER };
  trash = { data: [{ id: A }] };
  rpc = {
    purge_entry: { data: { result: 'deleted' } },
    purge_assets: { data: [{ asset_id: A, result: 'deleted', uses: null }] },
  };
  events = [];
  trashFilters = [];
  rpcCalls = [];
});

describe('purgeTrashed', () => {
  it('checks the session, then the trash under the editor\'s session, then creates the admin client and purges with the user as actor', async () => {
    const d = deps();
    await expect(purgeTrashed(d, 'entry', TENANT, [A])).resolves.toEqual({ ok: true, outcomes: [{ id: A, result: 'deleted', uses: [] }] });
    expect(events).toEqual(['getUser', 'trash_list', 'admin', 'purge_entry']);
    expect(trashFilters).toEqual([
      ['tenant_id', TENANT],
      ['kind', 'entry'],
      ['id', [A]],
    ]);
    expect(rpcCalls).toEqual([{ fn: 'purge_entry', args: { p_entry_id: A, p_actor: USER } }]);
  });

  it('answers auth without a verified session, before reading anything or creating the admin client', async () => {
    user = null;
    const d = deps();
    await expect(purgeTrashed(d, 'entry', TENANT, [A])).resolves.toEqual({ ok: false, code: 'auth' });
    expect(events).toEqual(['getUser']);
    expect(admin).not.toHaveBeenCalled();
  });

  it('answers not_found for an id RLS does not show in this tenant\'s trash, and never creates the admin client', async () => {
    trash = { data: [] };
    const d = deps();
    await expect(purgeTrashed(d, 'asset', TENANT, [A, B])).resolves.toEqual({
      ok: true,
      outcomes: [
        { id: A, result: 'not_found', uses: [] },
        { id: B, result: 'not_found', uses: [] },
      ],
    });
    expect(admin).not.toHaveBeenCalled();
    expect(rpcCalls).toEqual([]);
  });

  it('purges only the files RLS shows, once each, and answers in the caller\'s order', async () => {
    trash = { data: [{ id: A }, { id: C }] };
    const uses = [{ entry_id: B, type: 'news', title: 'Frétt', where: 'published' }];
    rpc.purge_assets = {
      data: [
        { asset_id: A, result: 'deleted', uses: null },
        { asset_id: C, result: 'in_use', uses },
      ],
    };
    const d = deps();
    await expect(purgeTrashed(d, 'asset', TENANT, [C, B, A, C])).resolves.toEqual({
      ok: true,
      outcomes: [
        { id: C, result: 'in_use', uses },
        { id: B, result: 'not_found', uses: [] },
        { id: A, result: 'deleted', uses: [] },
      ],
    });
    expect(rpcCalls).toEqual([{ fn: 'purge_assets', args: { p_asset_ids: [C, A], p_actor: USER } }]);
  });

  it('passes the database\'s refusals through', async () => {
    for (const result of ['still_public', 'in_flight', 'not_trashed', 'tenant_inactive'] as const) {
      rpc.purge_entry = { data: { result } };
      await expect(purgeTrashed(deps(), 'entry', TENANT, [A])).resolves.toEqual({ ok: true, outcomes: [{ id: A, result, uses: [] }] });
    }
  });

  it('answers auth when the trash read is refused for the session (401), without the admin client', async () => {
    trash = { data: null, error: { code: 'PGRST301' }, status: 401 };
    const d = deps();
    await expect(purgeTrashed(d, 'entry', TENANT, [A])).resolves.toEqual({ ok: false, code: 'auth' });
    expect(admin).not.toHaveBeenCalled();
  });

  it('throws a database error with its code only, and an answer it does not know', async () => {
    trash = { data: null, error: { code: '57014' }, status: 500 };
    await expect(purgeTrashed(deps(), 'entry', TENANT, [A])).rejects.toThrow('trash_list: 57014');
    trash = { data: [{ id: A }] };
    rpc.purge_entry = { error: { code: '42501' } };
    await expect(purgeTrashed(deps(), 'entry', TENANT, [A])).rejects.toThrow('purge_entry: 42501');
    rpc.purge_entry = { data: { result: 'gone' } };
    await expect(purgeTrashed(deps(), 'entry', TENANT, [A])).rejects.toThrow();
  });

  it('does nothing for no ids', async () => {
    const d = deps();
    await expect(purgeTrashed(d, 'asset', TENANT, [])).resolves.toEqual({ ok: true, outcomes: [] });
    expect(admin).not.toHaveBeenCalled();
  });
});

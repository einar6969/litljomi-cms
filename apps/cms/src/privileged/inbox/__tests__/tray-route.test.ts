// The entry of the tray (inbox/tray-route.ts; architecture §4.5, §5.6, §8.1; decision 120): the session, whose it
// is, the membership and an active tenant are asked before anything of the tray runs, and before the secret-key
// client is made. What the tray then does is tray.test.ts's, and with real files photo-request.integration.test.ts's.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TENANT = '00000000-0000-4000-8000-0000000000f1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const PLACE = '3e8a7f4b-5c6d-4e7f-9a0b-2c3d4e5f6a7b';

const state = vi.hoisted(() => ({
  user: null as string | null,
  /** The caller's row in `api.my_tenants`: null where they are no member, as where there is no such tenant. */
  tenant: null as Record<string, unknown> | null,
  secrets: 0,
  ran: [] as [string, unknown, unknown][],
  down: false,
}));
const client = {
  auth: { getUser: async () => ({ data: { user: state.user ? { id: state.user } : null }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from() {
    const chain: Record<string, unknown> = {
      maybeSingle: async () => (state.down ? { data: null, error: { code: 'XX000' } } : { data: state.tenant, error: null }),
    };
    for (const step of ['select', 'eq', 'limit']) chain[step] = () => chain;
    return chain;
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => client) }));
vi.mock('../../admin-client', () => ({
  createAdminClient: () => {
    state.secrets += 1;
    return {};
  },
}));
// The tray itself is not this file's: each stand-in says that it ran, with whose client and for which tenant,
// and makes the secret-key client as the real one does once it has asked for the place.
vi.mock('../tray', () => {
  const stand = (name: string) => async (deps: { editor: unknown; admin: () => unknown }, tenant: unknown, asked: unknown) => {
    state.ran.push([name, tenant, asked]);
    if (deps.editor !== client) throw new Error('not the session\'s own client');
    deps.admin();
    return { ok: true };
  };
  return { trayAddresses: stand('addresses'), takePhoto: stand('take'), declinePhoto: stand('decline') };
});
const { declinePhotoAsEditor, takePhotoAsEditor, trayAddressesAsEditor } = await import('../tray-route');

const at = { tenant: 'demo', userId: USER };
const all = [
  ['addresses', () => trayAddressesAsEditor(at, [PLACE]), [PLACE]],
  ['take', () => takePhotoAsEditor(at, PLACE), PLACE],
  ['decline', () => declinePhotoAsEditor(at, PLACE), PLACE],
] as const;
const member = { id: TENANT, slug: 'demo', name: 'Demo', status: 'active' };

beforeEach(() => {
  Object.assign(state, { user: USER, tenant: member, secrets: 0, ran: [], down: false });
});

describe.each(all)('the tray\'s %s', (name, act, asked) => {
  it('runs for a member of an active tenant, with their own session and the tenant as the database names it', async () => {
    expect(await act()).toEqual({ ok: true });
    expect(state.ran).toEqual([[name, member, asked]]);
    expect(state.secrets).toBe(1);
  });
  it.each<[string, Partial<typeof state>, string]>([
    ['there is no session', { user: null }, 'auth'],
    ['somebody else is signed in by now', { user: OTHER }, 'auth'],
    ['the caller is no member, or there is no such tenant', { tenant: null }, 'invalid'],
    ['the tenant is suspended', { tenant: { ...member, status: 'suspended' } }, 'invalid'],
    ['the tenant could not be read', { down: true }, 'error'],
  ])('is refused when %s: nothing of the tray runs, and the secret key is not asked for', async (_why, change, code) => {
    Object.assign(state, change);
    expect(await act()).toEqual({ ok: false, code });
    expect(state.ran).toEqual([]);
    expect(state.secrets).toBe(0);
  });
});

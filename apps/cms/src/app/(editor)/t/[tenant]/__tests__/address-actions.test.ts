// The actions of an address chosen before the first publication (decision 122.6): what each sends to the database, for whom, and
// what it answers. The tenant and the type are the registry's, and whether the type allows it is the module's word.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null; status?: number };
const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  tables: {} as Record<string, Answer>,
  rpc: {} as Record<string, (args: Record<string, unknown>) => Answer>,
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));
const fake = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const answer = async () => ({ data: null, error: null, ...state.tables[table] });
    const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: answer, maybeSingle: answer };
    return chain;
  },
  async rpc(name: string, args: Record<string, unknown>) {
    if (name !== 'entry_detail_by_id') state.calls.push({ name, args });
    return { data: null, error: null, status: 200, ...state.rpc[name]?.(args) };
  },
};
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => fake) }));

const { automaticAddressAction, chooseAddressAction, readAddressAction } = await import('../address-actions');
const { isAddress } = await import('@/editor/address');
const { addressAround } = await import('@/editor/server/chosen-address');
const { modules } = await import('@/modules/registry');
const { choosesAddress } = await import('@litljomi/cms-schema');

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const TENANT = '00000000-0000-4000-8000-0000000000f1';
// A module that allows it, and a type of a module with a page of its own that doesn't.
const allowing = modules.flatMap((m) => m.types.map((type) => ({ m, type }))).find(({ m, type }) => choosesAddress(m, type.name))!;
const other = modules.flatMap((m) => m.types.map((type) => ({ m, type }))).find(({ m, type }) => m.site[type.name]?.path && !choosesAddress(m, type.name))!;
const refused = (message: string) => () => ({ error: { code: 'P0001', message }, status: 400 });

let detail: Record<string, unknown>;
const given = ({ m, type }: typeof allowing, over: Record<string, unknown> = {}) => {
  state.tables = {
    entry_list: { data: { id: ENTRY, tenant_id: TENANT, type: type.name, slug: 'valin', title: 'Nýtt verk' } },
    my_tenants: { data: { id: TENANT, slug: m.tenant, status: 'active' } },
    tenant_sites: { data: [{ base_url: 'https://vefur.is' }] },
  };
  detail = { tenant_id: TENANT, type: type.name, slug: 'valin', slug_chosen: true, first_published_at: null, status: 'draft', ...over };
};
beforeEach(() => {
  state.user = { id: 'u1' };
  state.calls = [];
  state.rpc = { entry_detail_by_id: () => ({ data: detail }) };
  given(allowing);
});

describe('chooseAddressAction', () => {
  it('sends what was typed as a slug, and answers the address as it then is', async () => {
    const answer = await chooseAddressAction(ENTRY, '  Þjóðhátíð í Höfn! ');
    expect(state.calls).toEqual([{ name: 'choose_slug', args: { p_entry_id: ENTRY, p_slug: 'thjodhatid-i-hofn', p_chosen: true } }]);
    expect(answer).toMatchObject({ ok: true, address: { slug: 'valin', chosen: true } });
    expect(answer.ok && isAddress(answer.address) && answer.address.before.startsWith('https://vefur.is/')).toBe(true);
  });

  it('asks the database nothing for a type whose module does not allow it, and neither do the others, where none was chosen', async () => {
    given(other, { slug_chosen: false });
    expect(await chooseAddressAction(ENTRY, 'valin')).toEqual({ ok: false, code: 'error' });
    expect(await automaticAddressAction(ENTRY)).toEqual({ ok: false, code: 'error' });
    expect(await readAddressAction(ENTRY)).toBeNull();
    expect(state.calls).toEqual([]);
  });

  it('nor with no session, no id, nothing left of what was typed, or for an entry the session does not see', async () => {
    expect(await chooseAddressAction(ENTRY, '?!')).toEqual({ ok: false, code: 'empty' });
    expect(await chooseAddressAction('x', 'valin')).toEqual({ ok: false, code: 'error' });
    expect(await chooseAddressAction(ENTRY, 7 as unknown as string)).toEqual({ ok: false, code: 'error' });
    state.user = null;
    expect(await chooseAddressAction(ENTRY, 'valin')).toEqual({ ok: false, code: 'auth' });
    state.user = { id: 'u1' };
    state.tables.entry_list = { data: null };
    expect(await chooseAddressAction(ENTRY, 'valin')).toEqual({ ok: false, code: 'error' });
    expect(state.calls).toEqual([]);
  });

  it('a choice that was made is never said to have failed because the address could not be read after it', async () => {
    state.rpc.entry_detail_by_id = () => ({ error: { code: 'XX000' }, status: 500 });
    expect(await chooseAddressAction(ENTRY, 'valin')).toEqual({ ok: true, address: undefined });
  });

  it('says why it was refused', async () => {
    for (const [message, code] of [['slug_taken', 'taken'], ['slug_locked', 'published'], ['draft_locked', 'scheduled'], ['in_flight', 'publishing'], ['trashed', 'trashed'], ['not_found', 'error']] as const) {
      state.rpc.choose_slug = refused(message);
      expect(await chooseAddressAction(ENTRY, 'valin')).toEqual({ ok: false, code });
    }
    state.rpc.choose_slug = () => ({ error: { code: 'PGRST301' }, status: 401 });
    expect(await chooseAddressAction(ENTRY, 'valin')).toEqual({ ok: false, code: 'auth' });
  });
});

describe('automaticAddressAction', () => {
  it('gives the choice up for the title’s address, with a number where that is taken', async () => {
    state.rpc.choose_slug = ({ p_slug }) => (p_slug === 'nytt-verk' ? refused('slug_taken')() : {});
    expect(await automaticAddressAction(ENTRY)).toMatchObject({ ok: true });
    expect(state.calls.map(({ name, args }) => [name, args.p_slug, args.p_chosen])).toEqual([['choose_slug', 'nytt-verk', false], ['choose_slug', 'nytt-verk-2', false]]);
  });

  it('for none where the title gives none, and does nothing where none was chosen or the entry has been published', async () => {
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT, type: allowing.type.name, slug: 'valin', title: null } };
    await automaticAddressAction(ENTRY);
    expect(state.calls.map(({ args }) => args.p_slug)).toEqual([null]);
    state.calls = [];
    given(allowing, { slug_chosen: false });
    expect(await automaticAddressAction(ENTRY)).toMatchObject({ ok: true, address: { chosen: false } });
    given(allowing, { first_published_at: '2027-01-01T00:00:00Z' });
    expect(await automaticAddressAction(ENTRY)).toEqual({ ok: false, code: 'published' });
    expect(state.calls).toEqual([]);
  });
});

describe('a module that no longer allows it', () => {
  it('still shows an address that was chosen, which can be given up and not changed', async () => {
    given(other);
    expect(await readAddressAction(ENTRY)).toMatchObject({ slug: 'valin', chosen: true, offered: false });
    expect(await chooseAddressAction(ENTRY, 'annad')).toEqual({ ok: false, code: 'error' });
    expect(state.calls).toEqual([]);
    expect(await automaticAddressAction(ENTRY)).toMatchObject({ ok: true });
    expect(state.calls.map(({ name, args }) => [name, args.p_slug, args.p_chosen])).toEqual([['choose_slug', 'nytt-verk', false]]);
  });
});

describe('the address as it is shown', () => {
  it('says that the entry has been published or is in the trash, and is not known when it can’t be read', async () => {
    given(allowing, { first_published_at: '2027-01-01T00:00:00Z' });
    expect(await readAddressAction(ENTRY)).toBe('published');
    given(allowing, { status: 'archived' });
    expect(await readAddressAction(ENTRY)).toBe('trashed');
    expect(await automaticAddressAction(ENTRY)).toEqual({ ok: false, code: 'trashed' });
    state.rpc.entry_detail_by_id = () => ({ error: { code: 'XX000' }, status: 500 });
    expect(await readAddressAction(ENTRY)).toBeUndefined();
  });

  it('is the module’s path from the site’s root where the tenant has no site, and none where the path doesn’t hold the slug', () => {
    const { m, type } = allowing;
    const around = addressAround(null, m.tenant, type.name, ENTRY)!;
    expect(`${around.before}valin${around.after}`).toBe(m.site[type.name]!.path!({ id: ENTRY, type: type.name, slug: 'valin', sortAt: null }));
    expect(addressAround(null, m.tenant, 'engin-tegund', ENTRY)).toBeNull();
  });
});

// The entry page: what it reads, in what order it answers, and that a row of another tenant or
// type is never shown. The form itself is a stand-in here; its own tests cover it.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT ${to}`);
  }),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
}));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/editor/form/EntryForm', () => ({
  EntryForm: (p: { entryId: string; userId: string; restored: boolean; trashable: boolean; revisions: { mine: boolean }[]; initialStatus: unknown }) => (
    <div data-form={p.entryId} data-user={p.userId} data-restored={String(p.restored)} data-trashable={String(p.trashable)} data-mine={p.revisions.map((r) => r.mine).join(',')} data-status={JSON.stringify(p.initialStatus)} />
  ),
}));
vi.mock('@/editor/form/OutdatedDraft', () => ({ OutdatedDraft: ({ entryId }: { entryId: string }) => <div data-outdated={entryId} /> }));
vi.mock('@/editor/form/TrashedEntry', () => ({ TrashedEntry: ({ entryId }: { entryId: string }) => <div data-trashed={entryId} /> }));

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme', name: 'Acme', status: 'active' as 'active' | 'suspended' };
const OTHER_TENANT = '00000000-0000-4000-8000-0000000000f2';
const ENTRY_ID = '00000000-0000-4000-8000-0000000000e1';
const USER = 'u1';

type Detail = { tenant_id: string; type: string; slug: string | null; data: unknown; schema_version: number; draft_version: number; published_draft_version: number | null; first_published_at: string | null; status: string };
const detail = (over: Partial<Detail> = {}): Detail => ({
  tenant_id: TENANT.id, type: 'news', slug: null, data: { title: 'Frétt' }, schema_version: 2, draft_version: 4, published_draft_version: null, first_published_at: null, status: 'draft', ...over,
});

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  getUser: 0,
  tenant: null as unknown,
  /** Held back until released, to see what starts beside the tenant lookup. */
  tenantGate: null as Promise<void> | null,
  tenantError: false,
  detail: null as unknown,
  detailError: null as { code: string } | null,
  slugRows: {} as Record<string, { id: string } | null>,
  revisions: [] as unknown[],
  revisionsError: null as { code: string } | null,
  status: null as unknown,
  singleton: false,
  typeKnown: true,
  /** Every call that reaches the database or Auth, in the order it started. */
  log: [] as string[],
}));

vi.mock('@/lib/supabase/server', () => ({
  createEditorClient: vi.fn(async () => ({
    auth: {
      getUser: async () => {
        state.getUser += 1;
        state.log.push('getUser');
        return { data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } };
      },
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.log.push(`rpc:${name}:${Object.values(args).join(',')}`);
      if (name !== 'entry_detail_by_id') throw new Error(`unexpected rpc ${name}`);
      return { data: state.detailError ? null : state.detail, error: state.detailError, status: 200 };
    },
    from: (table: string) => {
      state.log.push(`from:${table}`);
      const filters: unknown[][] = [];
      const chain = {
        select: () => chain,
        eq: (...a: unknown[]) => (filters.push(['eq', ...a]), chain),
        is: (...a: unknown[]) => (filters.push(['is', ...a]), chain),
        not: (...a: unknown[]) => (filters.push(['not', ...a]), chain),
        order: () => chain,
        limit: (n: number) => (table === 'revision_list' ? Promise.resolve({ data: state.revisionsError ? null : state.revisions, error: state.revisionsError }) : (filters.push(['limit', n]), chain)),
        maybeSingle: async () => {
          if (table === 'publication_status') return { data: state.status, error: null };
          // entry_list, by slug: the live row, then the trashed one.
          const slug = filters.find((f) => f[0] === 'eq' && f[1] === 'slug')?.[2] as string;
          const trashed = filters.some((f) => f[0] === 'not' && f[1] === 'archived_at');
          return { data: trashed ? null : (state.slugRows[slug] ?? null), error: null };
        },
      };
      return chain;
    },
  })),
}));
vi.mock('@/lib/tenant', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/tenant')>()),
  currentTenant: vi.fn(async () => {
    state.log.push('tenant');
    await state.tenantGate;
    if (state.tenantError) throw new Error('my_tenants: 57014');
    return state.tenant;
  }),
}));
vi.mock('@/modules/registry', () => ({
  getType: (_slug: string, name: string) => (state.typeKnown && name === 'news' ? { name: 'news', label: 'Frétt', version: 2, orderBy: 'date', preview: { title: 'title' }, fields: {} } : undefined),
  getModule: () => ({ branding: {}, structure: [{ type: 'news', label: 'Fréttir', singleton: state.singleton }], site: {} }),
}));
vi.mock('@/editor/form/descriptors', () => ({ describeFields: () => [{ key: 'title', kind: 'text', label: 'Titill', required: true }] }));

const { default: EntryPage, generateMetadata } = await import('../page');

const params = (entry: string, type = 'news') => Promise.resolve({ tenant: 'acme', type, entry });
const render = async (entry = ENTRY_ID, searchParams: Record<string, string> = {}, type = 'news') => {
  const page = await EntryPage({ params: params(entry, type), searchParams: Promise.resolve(searchParams) });
  return page === null ? null : renderToStaticMarkup(page);
};

beforeEach(() => {
  Object.assign(state, {
    user: { id: USER }, getUser: 0, tenant: { ...TENANT }, tenantGate: null, tenantError: false, detail: detail(), detailError: null,
    slugRows: {}, revisions: [], revisionsError: null, status: null, singleton: false, typeKnown: true, log: [],
  });
});

describe('the entry page', () => {
  it("shows the entry's form to the signed-in editor, with the way back to its row in the list", async () => {
    const html = await render();
    expect(html).toContain(`data-form="${ENTRY_ID}"`);
    expect(html).toContain(`data-user="${USER}"`);
    expect(html).toContain('data-trashable="true"');
    expect(html).toContain('data-restored="false"');
    expect(html).toContain(`href="/t/acme/news#e-${ENTRY_ID}"`);
    // The page says which entry it shows, whatever its address (the browser specs read it).
    expect(html).toContain(`<main class="page" data-entry="${ENTRY_ID}">`);
  });

  it('asks Auth who the editor is once in the request, the history included', async () => {
    state.revisions = [
      { id: 'r2', committed_at: '2026-11-04T12:00:00Z', requested_by: USER, is_published: true },
      { id: 'r1', committed_at: '2026-11-03T12:00:00Z', requested_by: 'someone-else', is_published: false },
    ];
    const html = await render();
    expect(state.getUser).toBe(1);
    // "Mine" is decided by the user the page verified.
    expect(html).toContain('data-mine="true,false"');
  });

  it('reads the entry once', async () => {
    await render();
    expect(state.log.filter((l) => l.startsWith('rpc:'))).toEqual([`rpc:entry_detail_by_id:${ENTRY_ID}`]);
  });

  it('starts the tenant lookup, the check of the editor and the read of an entry id together', async () => {
    let release = () => {};
    state.tenantGate = new Promise<void>((resolve) => (release = resolve));
    const page = render();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // (The tenant lookup is once per request in the app, by React's cache, which a test has none of.)
    expect([...new Set(state.log)].sort()).toEqual(['getUser', `rpc:entry_detail_by_id:${ENTRY_ID}`, 'tenant']);
    release();
    expect(await page).toContain(`data-form="${ENTRY_ID}"`);
    // Then the history and the publishing state, and nothing else.
    expect(state.log.filter((l) => l.startsWith('from:')).sort()).toEqual(['from:publication_status', 'from:revision_list']);
    expect(state.log.filter((l) => l.startsWith('rpc:'))).toHaveLength(1);
  });

  it('looks a slug up only once the tenant and the type are known, then reads that entry', async () => {
    state.slugRows = { 'jolabakstur': { id: ENTRY_ID } };
    let release = () => {};
    state.tenantGate = new Promise<void>((resolve) => (release = resolve));
    const page = render('jolabakstur');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([...new Set(state.log)].sort()).toEqual(['getUser', 'tenant']);
    release();
    expect(await page).toContain(`data-form="${ENTRY_ID}"`);
    expect(state.log).toContain(`rpc:entry_detail_by_id:${ENTRY_ID}`);
    expect(state.getUser).toBe(1);
  });

  it('passes the publishing state and the restored marker to the form', async () => {
    state.status = { entry_id: ENTRY_ID, state: 'succeeded' };
    const html = await render(ENTRY_ID, { restored: '1' });
    expect(html).toContain('data-restored="true"');
    expect(html).toContain('succeeded');
  });

  it('a singleton entry goes back home and cannot be put in the trash', async () => {
    state.singleton = true;
    const html = await render();
    expect(html).toContain('data-trashable="false"');
    expect(html).not.toContain('#e-');
  });
});

describe('what the entry page answers', () => {
  it('404 for a tenant the editor cannot see, whatever the other reads say', async () => {
    state.tenant = null;
    await expect(render()).rejects.toThrow('NOT_FOUND');
    state.user = null;
    state.detailError = { code: '42501' };
    await expect(render()).rejects.toThrow('NOT_FOUND');
  });

  it('nothing for an inactive tenant, and nothing of the entry is used', async () => {
    state.tenant = { ...TENANT, status: 'suspended' };
    expect(await render()).toBeNull();
    state.detailError = { code: '57014' };
    expect(await render()).toBeNull();
    expect(state.log).not.toContain('from:revision_list');
    expect(state.log).not.toContain('from:publication_status');
  });

  it('404 for a type that is not in the module', async () => {
    await expect(render(ENTRY_ID, {}, 'other')).rejects.toThrow('NOT_FOUND');
    state.typeKnown = false;
    await expect(render()).rejects.toThrow('NOT_FOUND');
  });

  it('sends a signed-out editor to /login, before the entry is looked at', async () => {
    state.user = null;
    state.detail = null;
    await expect(render()).rejects.toThrow('REDIRECT /login');
  });

  it('404 for an entry that is not there, by id or by slug', async () => {
    state.detail = null;
    await expect(render()).rejects.toThrow('NOT_FOUND');
    await expect(render('enginn-slikur')).rejects.toThrow('NOT_FOUND');
    await expect(render('Not A Slug')).rejects.toThrow('NOT_FOUND');
  });

  it("404 for an entry id of another tenant: nothing of it is rendered or read further", async () => {
    state.detail = detail({ tenant_id: OTHER_TENANT, data: { title: 'Leyndarmál' } });
    await expect(render()).rejects.toThrow('NOT_FOUND');
    expect(state.log).not.toContain('from:revision_list');
    expect(state.log).not.toContain('from:publication_status');
  });

  it('404 for an entry id of another type', async () => {
    state.detail = detail({ type: 'events' });
    await expect(render()).rejects.toThrow('NOT_FOUND');
    expect(state.log).not.toContain('from:revision_list');
  });

  it('throws a database error, never reading it as "not found"', async () => {
    state.detailError = { code: '57014' };
    await expect(render()).rejects.toThrow('entry_detail_by_id: 57014');
    state.detailError = null;
    state.revisionsError = { code: '57014' };
    await expect(render()).rejects.toThrow('revision_list: 57014');
    state.revisionsError = null;
    state.tenantError = true;
    await expect(render()).rejects.toThrow('my_tenants: 57014');
  });

  it('an entry in the trash shows the restore view, with no history or publishing state read', async () => {
    state.detail = detail({ status: 'archived' });
    const html = await render();
    expect(html).toContain(`data-trashed="${ENTRY_ID}"`);
    expect(html).not.toContain('data-form');
    expect(state.log).not.toContain('from:revision_list');
    expect(state.log).not.toContain('from:publication_status');
  });

  it('a draft of an older version shows the update view, with no history read', async () => {
    state.detail = detail({ schema_version: 1 });
    const html = await render();
    expect(html).toContain(`data-outdated="${ENTRY_ID}"`);
    expect(html).not.toContain('data-form');
    expect(state.log).not.toContain('from:revision_list');
  });
});

describe("the entry page's title", () => {
  it("is the entry's title, a singleton's its place in the navigation", async () => {
    expect((await generateMetadata({ params: params(ENTRY_ID) })).title).toContain('Frétt');
    state.singleton = true;
    expect((await generateMetadata({ params: params(ENTRY_ID) })).title).toContain('Fréttir');
  });

  it("keeps the app's title for an entry of another tenant, an unknown type or an unknown tenant", async () => {
    state.detail = detail({ tenant_id: OTHER_TENANT, data: { title: 'Leyndarmál' } });
    expect(await generateMetadata({ params: params(ENTRY_ID) })).toEqual({});
    state.detail = detail();
    expect(await generateMetadata({ params: params(ENTRY_ID, 'other') })).toEqual({});
    state.tenant = null;
    state.detailError = { code: '57014' };
    expect(await generateMetadata({ params: params(ENTRY_ID) })).toEqual({});
  });
});

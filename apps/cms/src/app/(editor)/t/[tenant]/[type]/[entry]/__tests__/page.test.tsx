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
const form = vi.hoisted(() => ({ together: null as { notes: unknown; names: Promise<unknown> } | null }));
vi.mock('@/editor/form/EntryForm', () => ({
  EntryForm: (p: { tenant: { autoReleases?: boolean; sendAgain?: boolean }; entryId: string; userId: string; restored: string | null; taken: string | null; replaced: { id: string }[]; trashable: boolean; history: { items: { id: string }[] } | null; initialStatus: unknown; initialSchedules: unknown; back: { href: string }; together: { notes: unknown; names: Promise<unknown> } }) => (
    ((form.together = p.together), null),
    <div data-notes={JSON.stringify(p.together.notes)} data-form={p.entryId} data-user={p.userId} data-restored={String(p.restored)} data-taken={String(p.taken)} data-replaced={p.replaced.map((r) => r.id).join(',')} data-trashable={String(p.trashable)} data-history={p.history?.items.map((i) => i.id).join(',')} data-status={JSON.stringify(p.initialStatus)} data-back={p.back.href} data-auto-releases={String(p.tenant.autoReleases)} data-send-again={String(p.tenant.sendAgain)} data-schedule={JSON.stringify(p.initialSchedules)} />
  ),
}));
vi.mock('@/editor/form/NewEntryForm', () => ({
  NewEntryForm: (p: { pageId: string; another: string; type: string; schemaVersion: number; uses?: unknown; back: { href: string }; history: { items: unknown[] } }) => <div data-new={p.type} data-page={p.pageId} data-another={p.another} data-version={p.schemaVersion} data-uses={String(p.uses)} data-back={p.back.href} data-history={p.history.items.length} />,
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
  /** What the early lookup (by type and slug, in every tenant of the editor's) answers; unset: the slugRows row, in TENANT. */
  earlyRows: null as { id: string; tenant_id: string }[] | null,
  earlyError: null as { code: string } | null,
  /** The filters the early lookup was sent with. */
  earlyFilters: [] as unknown[][],
  /** The row the lookup of a trashed entry by slug finds. */
  trashedRow: null as { id: string } | null,
  history: null as unknown,
  historyError: null as { code: string } | null,
  replaced: [] as unknown[],
  replacedError: null as { code: string } | null,
  status: null as unknown,
  notes: [] as unknown[] | null,
  schedules: [] as { action: string; due_at: string }[] | null,
  /** api.feature_enabled for `shared_releases`: its answer, or a failure. */
  feature: { data: false, error: null } as { data: unknown; error: { code: string } | null } | 'throw',
  singleton: false,
  /** The type is the introduction of the list „events“. */
  introduces: false,
  typeKnown: true,
  /** Every call that reaches the database or Auth, in the order it started. */
  log: [] as string[],
}));

const people = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/privileged/editors/people-route', () => ({ tenantPeopleAsEditor: people.read }));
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
      if (name === 'feature_enabled') {
        if (state.feature === 'throw') throw new Error('fetch failed');
        return state.feature;
      }
      if (name === 'entry_history') return { data: state.historyError ? null : state.history, error: state.historyError };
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
        in: (...a: unknown[]) => (filters.push(['in', ...a]), chain),
        order: () => (table === 'entry_note_list' && filters.push(['order']) && filters.filter((f) => f[0] === 'order').length === 2 ? (Promise.resolve({ data: state.notes, error: state.notes === null ? { code: '57014' } : null }) as never) : chain),
        limit: (n: number) => {
          filters.push(['limit', n]);
          if (table === 'entry_schedule_list') return Promise.resolve({ data: state.schedules, error: state.schedules === null ? { code: '57014' } : null }) as never;
          if (table === 'copy_check_list') return Promise.resolve({ data: [], error: null }) as never;
          if (table === 'replaced_draft_list') return Promise.resolve({ data: state.replacedError ? null : state.replaced, error: state.replacedError }) as never;
          // entry_list by type and slug with no tenant named: the early lookup, answered at once.
          if (table === 'entry_list' && !filters.some((f) => f[0] === 'eq' && f[1] === 'tenant_id')) {
            state.log.push('early-slug');
            state.earlyFilters = filters;
            const slug = filters.find((f) => f[0] === 'eq' && f[1] === 'slug')?.[2] as string;
            const own = state.slugRows[slug];
            const rows = state.earlyRows ?? (own ? [{ id: own.id, tenant_id: '00000000-0000-4000-8000-0000000000f1' }] : []);
            return Promise.resolve({ data: state.earlyError ? null : rows, error: state.earlyError }) as never;
          }
          return chain;
        },
        maybeSingle: async () => {
          if (table === 'publication_status') return { data: state.status, error: null };
          // entry_list, by slug: the live row, then the trashed one.
          const slug = filters.find((f) => f[0] === 'eq' && f[1] === 'slug')?.[2] as string;
          const trashed = filters.some((f) => f[0] === 'not' && f[1] === 'archived_at');
          return { data: trashed ? state.trashedRow : (state.slugRows[slug] ?? null), error: null };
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
  getModule: () => ({ branding: {}, structure: state.introduces ? [{ type: 'events', label: 'Viðburðir', intro: { type: 'news', label: 'Inngangur', publish: 'Birta' } }] : [{ type: 'news', label: 'Fréttir', singleton: state.singleton }], site: {} }),
}));
vi.mock('@/editor/form/descriptors', () => ({ describeFields: () => [{ key: 'title', kind: 'text', label: 'Titill', required: true }], formSections: () => [] }));

const HISTORY = {
  items: [{ id: 'q2', action: 'unpublish', revision_id: null, at: '2026-12-22T10:00:00Z' }, { id: 'q1', action: 'publish', revision_id: 'rev-1', at: '2026-12-21T16:31:00Z' }],
  next: null, site: null, draft: null,
};

const { default: EntryPage, generateMetadata } = await import('../page');

const params = (entry: string, type = 'news') => Promise.resolve({ tenant: 'acme', type, entry });
const render = async (entry = ENTRY_ID, searchParams: Record<string, string> = {}, type = 'news') => {
  const page = await EntryPage({ params: params(entry, type), searchParams: Promise.resolve(searchParams) });
  return page === null ? null : renderToStaticMarkup(page);
};

beforeEach(() => {
  state.schedules = [];
  people.read.mockReset().mockResolvedValue({ ok: true, you: USER, people: [], invitations: 0 });
  Object.assign(state, {
    user: { id: USER }, getUser: 0, tenant: { ...TENANT }, tenantGate: null, tenantError: false, detail: detail(), detailError: null,
    slugRows: {}, earlyRows: null, earlyError: null, earlyFilters: [], trashedRow: null, history: HISTORY, historyError: null, status: null, notes: [], feature: { data: false, error: null }, singleton: false, introduces: false, typeKnown: true, log: [],
  });
});

describe('the page of a new entry (WR-12)', () => {
  it('is the type\u2019s form with an id of its own each time, for the signed-in editor, and nothing is looked for or made', async () => {
    const [one, two] = [(await render('_new', { n: 'a1' }))!, (await render('_new', { n: 'a1' }))!];
    expect(one).toContain('data-new="news"');
    expect(one).toMatch(/data-page="[0-9a-f-]{36}" data-another="a1" data-version="2" data-uses="undefined" data-back="\/t\/acme\/news" data-history="0"/);
    expect(/data-page="(.*?)"/.exec(one)![1]).not.toBe(/data-page="(.*?)"/.exec(two)![1]);
    // It shows no entry, and says so to who asks which one it shows.
    expect(one).not.toContain('data-entry');
    expect(state.log.filter((l) => !['getUser', 'tenant', 'from:tenant_sites'].includes(l) && !l.startsWith('rpc:feature_enabled'))).toEqual([]);
    expect((await generateMetadata({ params: params('_new') })).title).toBe('Ný færsla | Vefstjórn');
  });

  it('asked for without a query of its own it goes to one, another each time: no two new forms share an address', async () => {
    const to = async (query: Record<string, string> = {}) => /^REDIRECT (\/t\/acme\/news\/_new\?n=[0-9a-f]{24})$/.exec(await render('_new', query).then(() => '', (error: Error) => error.message))?.[1];
    const [one, two] = [await to(), await to()];
    expect(one).toBeDefined();
    expect(two).toBeDefined();
    expect(one).not.toBe(two);
    for (const n of ['', 'a b', 'x'.repeat(65)]) expect(await to({ n }), n).toBeDefined();
  });

  it('is not there for a single page, for a type or a tenant that is not, or without a session', async () => {
    state.user = null;
    await expect(render('_new')).rejects.toThrow('REDIRECT');
    state.user = { id: USER };
    await expect(render('_new', {}, 'other')).rejects.toThrow('NOT_FOUND');
    state.singleton = true;
    await expect(render('_new')).rejects.toThrow('NOT_FOUND');
    expect(await generateMetadata({ params: params('_new') })).toEqual({ title: 'Síðan fannst ekki | Vefstjórn' });
    state.tenant = null;
    await expect(render('_new')).rejects.toThrow('NOT_FOUND');
    state.tenant = { ...TENANT, status: 'suspended' };
    state.singleton = false;
    expect(await render('_new')).toBeNull();
  });
});

describe('the entry page', () => {
  it("shows the entry's form to the signed-in editor, with the way back to its row in the list", async () => {
    const html = await render();
    expect(html).toContain(`data-form="${ENTRY_ID}"`);
    expect(html).toContain(`data-user="${USER}"`);
    expect(html).toContain('data-trashable="true"');
    expect(html).toContain('data-restored="null"');
    expect(html).toContain(`data-back="/t/acme/news#e-${ENTRY_ID}"`);
    // The page says which entry it shows, whatever its address (the browser specs read it).
    expect(html).toContain(`<main class="page page-ed page-entry" data-entry="${ENTRY_ID}">`);
  });

  it('asks Auth who the editor is once in the request, and gives the form the first page of the history', async () => {
    const html = await render();
    expect(state.getUser).toBe(1);
    expect(html).toContain('data-history="q2,q1"');
    // Nothing to show is nothing, not an error.
    state.history = null;
    expect(await render()).toContain(`data-form="${ENTRY_ID}"`);
  });

  it('reads the entry once', async () => {
    await render();
    expect(state.log.filter((l) => l.startsWith('rpc:entry_detail_by_id'))).toEqual([`rpc:entry_detail_by_id:${ENTRY_ID}`]);
  });

  it("asks the tenant's switches for automatic releases and for sending again once each, with the form, and gives the form their answers", async () => {
    state.feature = { data: true, error: null };
    let html = await render();
    expect(state.log.filter((l) => l.startsWith('rpc:feature_enabled'))).toEqual([`rpc:feature_enabled:shared_releases,${TENANT.id}`, `rpc:feature_enabled:send_again,${TENANT.id}`, `rpc:feature_enabled:scheduled_withdrawal,${TENANT.id}`, `rpc:feature_enabled:scheduled_publishing,${TENANT.id}`, `rpc:feature_enabled:shared_preview,${TENANT.id}`]);
    expect(html).toContain('data-auto-releases="true"');
    // „Reyna aftur“ at the site line only where the switch `send_again` is on (stage 6).
    expect(html).toContain('data-send-again="true"');

    // Off, and every failure, is off: the form says the next publish.
    for (const feature of [{ data: false, error: null }, { data: null, error: { code: 'PGRST202' } }, 'throw'] as const) {
      state.feature = feature;
      state.log = [];
      html = await render();
      expect(state.log.filter((l) => l.startsWith('rpc:feature_enabled'))).toHaveLength(5);
      expect(html).toContain('data-auto-releases="false"');
      expect(html).toContain('data-send-again="false"');
    }
  });

  it('gives the form the time that waits to the minute, and tells a failed read from none', async () => {
    state.schedules = [{ action: 'unpublish', due_at: '2027-01-05T10:00:00+00:00' }];
    expect(await render()).toContain('data-schedule="{&quot;publish&quot;:null,&quot;unpublish&quot;:{&quot;at&quot;:&quot;2027-01-05T10:00+00:00&quot;}}"');
    state.schedules = [];
    expect(await render()).toContain('data-schedule="{&quot;publish&quot;:null,&quot;unpublish&quot;:null}"');
    state.schedules = null;
    expect(await render()).toContain('data-schedule="&quot;unread&quot;"');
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
    // Then the history, the publishing state, the replaced drafts, the switches and the entries that refer to this one, and nothing else.
    expect(state.log.filter((l) => l.startsWith('from:')).sort()).toEqual(['from:copy_check_list', 'from:entry_note_list', 'from:entry_schedule_list', 'from:publication_status', 'from:replaced_draft_list', 'from:tenant_sites']);
    expect(state.log.filter((l) => l.startsWith('rpc:'))).toEqual([
      `rpc:entry_detail_by_id:${ENTRY_ID}`,
      `rpc:entry_history:${TENANT.id},${ENTRY_ID},,,100`,
      `rpc:feature_enabled:shared_releases,${TENANT.id}`,
      `rpc:feature_enabled:send_again,${TENANT.id}`,
      `rpc:feature_enabled:scheduled_withdrawal,${TENANT.id}`, `rpc:feature_enabled:scheduled_publishing,${TENANT.id}`,
      `rpc:entry_uses:${ENTRY_ID}`,
      `rpc:feature_enabled:shared_preview,${TENANT.id}`,
    ]);
  });

  it('starts a slug\'s lookup beside the tenant lookup, and reads the entry once the tenant is known', async () => {
    state.slugRows = { 'jolabakstur': { id: ENTRY_ID } };
    let release = () => {};
    state.tenantGate = new Promise<void>((resolve) => (release = resolve));
    const page = render('jolabakstur');
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Asked already, but nothing of the entry is read before the tenant has answered.
    expect(state.log).toContain('early-slug');
    expect(state.log.filter((l) => l.startsWith('rpc:'))).toEqual([]);
    release();
    expect(await page).toContain(`data-form="${ENTRY_ID}"`);
    expect(state.log).toContain(`rpc:entry_detail_by_id:${ENTRY_ID}`);
    // One lookup in all: the lookup by tenant is not made when the early one found the entry.
    expect(state.log.filter((l) => l === 'from:entry_list')).toHaveLength(1);
    expect(state.getUser).toBe(1);
  });

  it('asks early only for live, published entries of the type with that slug', async () => {
    state.slugRows = { 'jolabakstur': { id: ENTRY_ID } };
    await render('jolabakstur');
    expect(state.earlyFilters).toEqual([
      ['eq', 'type', 'news'],
      ['eq', 'slug', 'jolabakstur'],
      ['not', 'first_published_at', 'is', null],
      ['is', 'archived_at', null],
      ['limit', 20],
    ]);
  });

  it('an old link to an entry now in the trash still finds it, by the lookup by tenant', async () => {
    state.trashedRow = { id: ENTRY_ID };
    state.detail = detail({ status: 'archived' });
    await render('jolabakstur');
    expect(state.log).toContain(`rpc:entry_detail_by_id:${ENTRY_ID}`);
  });

  it('asks nothing early for a key or a type name of another form', async () => {
    await expect(render('Not A Slug')).rejects.toThrow('NOT_FOUND');
    await expect(render('jolabakstur', {}, 'Not A Type')).rejects.toThrow('NOT_FOUND');
    expect(state.log).not.toContain('early-slug');
  });

  it('for an inactive tenant, a slug found early is not read further', async () => {
    state.slugRows = { 'jolabakstur': { id: ENTRY_ID } };
    state.tenant = { ...TENANT, status: 'suspended' };
    expect(await render('jolabakstur')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0)); // whatever was started has had its turn
    expect(state.log.filter((l) => l.startsWith('rpc:'))).toEqual([]);
  });

  it('uses only the row of the tenant in the address when other tenants of the editor hold the slug too', async () => {
    const OTHER_ENTRY = '00000000-0000-4000-8000-0000000000e9';
    state.earlyRows = [{ id: OTHER_ENTRY, tenant_id: '00000000-0000-4000-8000-0000000000f2' }, { id: ENTRY_ID, tenant_id: TENANT.id }];
    expect(await render('jolabakstur')).toContain(`data-form="${ENTRY_ID}"`);
    expect(state.log.filter((l) => l.startsWith('rpc:entry_detail_by_id'))).toEqual([`rpc:entry_detail_by_id:${ENTRY_ID}`]);
  });

  it('never opens another tenant\'s entry of the same slug: the lookup by tenant decides, and finds none', async () => {
    state.earlyRows = [{ id: '00000000-0000-4000-8000-0000000000e9', tenant_id: '00000000-0000-4000-8000-0000000000f2' }];
    await expect(render('jolabakstur')).rejects.toThrow('NOT_FOUND');
    expect(state.log.filter((l) => l.startsWith('rpc:'))).toEqual([]);
    // Asked again by tenant (live, then trashed), as before the early lookup existed.
    expect(state.log.filter((l) => l === 'from:entry_list').length).toBeGreaterThan(1);
  });

  it('an early lookup that fails is an error only where the lookup was due: not for an unknown tenant or type', async () => {
    state.earlyError = { code: '57014' };
    await expect(render('jolabakstur')).rejects.toThrow('entry_list: 57014');
    state.tenant = null;
    await expect(render('jolabakstur')).rejects.toThrow('NOT_FOUND');
    state.tenant = { ...TENANT };
    await expect(render('jolabakstur', {}, 'other')).rejects.toThrow('NOT_FOUND');
  });

  // Decision 117: the notes come with the form and the names after it, however long they take.
  it('gives the form the entry\u2019s notes, or that they could not be read, and never waits for the names', async () => {
    people.read.mockReturnValue(new Promise(() => undefined));
    expect(await render()).toContain('data-notes="{&quot;ok&quot;:true,&quot;value&quot;:[]}"');
    expect(people.read).toHaveBeenCalledExactlyOnceWith('acme');
    state.notes = null;
    expect(await render()).toContain('data-notes="{&quot;ok&quot;:false');
  });

  it('names that could not be read are said to be that, and take nothing from the form', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    people.read.mockRejectedValue(new Error('getUserById: 500'));
    expect(await render()).toContain(`data-form="${ENTRY_ID}"`);
    await expect(form.together!.names).resolves.toEqual({ ok: false });
    people.read.mockResolvedValue({ ok: false, code: 'auth' });
    await render();
    await expect(form.together!.names).resolves.toEqual({ ok: false });
    logged.mockRestore();
  });

  it('passes the publishing state to the form', async () => {
    state.status = { entry_id: ENTRY_ID, state: 'succeeded' };
    expect(await render()).toContain('succeeded');
  });

  it('WR-16: gives the form the replaced drafts, and after one was taken back says when it was last saved; an unknown one says nothing', async () => {
    state.replaced = [{ id: 'copy-1', draft_version: 3, reason: 'conflict', saved_at: '2026-12-27T13:58:00Z' }];
    expect(await render(ENTRY_ID, { taken: 'copy-1' })).toContain('data-taken="2026-12-27T13:58:00Z" data-replaced="copy-1"');
    for (const taken of ['copy-9', 'null', '']) expect(await render(ENTRY_ID, { taken })).toContain('data-taken="null"');
    // They cannot be read: the form opens all the same.
    state.replacedError = { code: '57014' };
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await render(ENTRY_ID, { taken: 'copy-1' })).toContain('data-taken="null" data-replaced=""');
    log.mockRestore();
  });

  it('after a restore says when the version was published; anything but one of the entry’s versions says nothing', async () => {
    expect(await render(ENTRY_ID, { restored: 'rev-1' })).toContain('data-restored="2026-12-21T16:31:00Z"');
    for (const restored of ['1', 'rev-9', 'q1', 'null', '']) expect(await render(ENTRY_ID, { restored })).toContain('data-restored="null"');
  });

  it('a singleton entry goes back home and cannot be put in the trash', async () => {
    state.singleton = true;
    const html = await render();
    expect(html).toContain('data-trashable="false"');
    expect(html).toContain('data-back="/t/acme"');
  });

  it('a list’s introduction keeps its own address, and goes back to the list it stands over', async () => {
    state.introduces = true;
    const html = await render();
    expect(html).toContain(`data-form="${ENTRY_ID}"`);
    expect(html).toContain('data-trashable="false"');
    expect(html).toContain('data-back="/t/acme/events"');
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
    expect(state.log.some((l) => l.startsWith('rpc:entry_history'))).toBe(false);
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
    expect(state.log.some((l) => l.startsWith('rpc:entry_history'))).toBe(false);
    expect(state.log).not.toContain('from:publication_status');
  });

  it('404 for an entry id of another type', async () => {
    state.detail = detail({ type: 'events' });
    await expect(render()).rejects.toThrow('NOT_FOUND');
    expect(state.log.some((l) => l.startsWith('rpc:entry_history'))).toBe(false);
  });

  it('throws a database error, never reading it as "not found"', async () => {
    state.detailError = { code: '57014' };
    await expect(render()).rejects.toThrow('entry_detail_by_id: 57014');
    state.detailError = null;
    state.historyError = { code: '57014' };
    await expect(render()).rejects.toThrow('entry_history: 57014');
    state.historyError = null;
  state.replaced = [];
  state.replacedError = null;
    state.tenantError = true;
    await expect(render()).rejects.toThrow('my_tenants: 57014');
  });

  it('an entry in the trash shows the restore view, with no history or publishing state read', async () => {
    state.detail = detail({ status: 'archived' });
    const html = await render();
    expect(html).toContain(`data-trashed="${ENTRY_ID}"`);
    expect(html).not.toContain('data-form');
    expect(state.log.some((l) => l.startsWith('rpc:entry_history'))).toBe(false);
    expect(state.log).not.toContain('from:publication_status');
    expect(state.log.some((l) => l.startsWith('rpc:feature_enabled'))).toBe(false);
  });

  it('a draft of an older version shows the update view, with no history read', async () => {
    state.detail = detail({ schema_version: 1 });
    const html = await render();
    expect(html).toContain(`data-outdated="${ENTRY_ID}"`);
    expect(html).not.toContain('data-form');
    expect(state.log.some((l) => l.startsWith('rpc:entry_history'))).toBe(false);
  });
});

describe("the entry page's title", () => {
  it("is the entry's title, a singleton's its place in the navigation", async () => {
    expect((await generateMetadata({ params: params(ENTRY_ID) })).title).toBe('Frétt | Vefstjórn');
    state.singleton = true;
    expect((await generateMetadata({ params: params(ENTRY_ID) })).title).toBe('Fréttir | Vefstjórn');
  });

  it("is the 404's for an entry of another tenant, an unknown type or an unknown tenant", async () => {
    state.detail = detail({ tenant_id: OTHER_TENANT, data: { title: 'Leyndarmál' } });
    expect(await generateMetadata({ params: params(ENTRY_ID) })).toEqual({ title: 'Síðan fannst ekki | Vefstjórn' });
    state.detail = detail();
    expect(await generateMetadata({ params: params(ENTRY_ID, 'other') })).toEqual({ title: 'Síðan fannst ekki | Vefstjórn' });
    state.tenant = null;
    state.detailError = { code: '57014' };
    expect(await generateMetadata({ params: params(ENTRY_ID) })).toEqual({ title: 'Síðan fannst ekki | Vefstjórn' });
  });
});

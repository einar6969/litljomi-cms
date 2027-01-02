import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT ${to}`);
  }),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/',
}));
const cookie = vi.hoisted(() => ({ view: undefined as string | undefined }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (name: string) => (name === 'entry_view' && cookie.view ? { name, value: cookie.view } : undefined) }) }));
// `prefetch` is shown as data-prefetch, so the tests see which links are not prefetched.
vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={prefetch === undefined ? undefined : String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
// The entry's form, as a singleton type's page shows it: a stand-in, its own tests cover it.
vi.mock('@/editor/form/EntryForm', () => ({
  EntryForm: (p: { entryId: string; userId: string; restored: string | null; trashable: boolean }) => <div data-form={p.entryId} data-user={p.userId} data-restored={String(p.restored)} data-trashable={String(p.trashable)} />,
}));
vi.mock('@/editor/form/descriptors', () => ({ describeFields: () => [{ key: 'title', kind: 'text', label: 'Titill', required: true }], formSections: () => [] }));
vi.mock('@/editor/NewEntryButton', () => ({ NewEntryButton: () => <button data-new-entry="" /> }));
vi.mock('@/editor/OpenSingleton', () => ({ OpenSingleton: ({ type }: { type: string }) => <div data-open-singleton={type} /> }));
vi.mock('@/editor/here', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/editor/here')>()), NoteVisit: ({ userId }: { userId: string }) => <i data-note-visit={userId} /> }));
vi.mock('@/editor/KeptPage', () => ({ KeptPage: ({ stamp }: { stamp: string }) => <i data-kept={stamp} /> }));
const HISTORY = { items: [{ id: 'q1', action: 'publish', revision_id: 'rev-1', at: '2026-12-21T16:31:00Z' }], next: null, site: null, draft: null };
const rows = vi.hoisted(() => ({
  data: [] as unknown[],
  error: null as { code: string } | null,
  calls: [] as unknown[][],
  /** Every table read, and every rpc: a page render must never call a function that writes. */
  tables: [] as string[],
  rpcs: [] as { name: string; args: unknown }[],
  detail: null as unknown,
  user: { id: 'u1' } as { id: string } | null,
  getUser: 0,
  /** Each status filter's count, for the head-only counts (null: the count fails). */
  counts: { draft: 0, published: 0, changed: 0, unpublished: 0 } as Record<string, number | null>,
  /** The count queries' filters, one list per count. */
  countCalls: [] as unknown[][][],
  /** api.draft_asset_refs: its rows, and the filters asked. */
  media: [] as { entry_id: string; asset_id: string }[],
  mediaCalls: [] as unknown[][],
  /** api.changes_since_visit, for the dots; null: the read fails. */
  changes: [] as { entry_id: string; saved_by: string; saved_at: string }[] | null,
}));
vi.mock('@/privileged/editors/people-route', () => ({ tenantPeopleAsEditor: vi.fn(async () => ({ ok: true, you: 'u1', people: [], invitations: 0 })) }));
vi.mock('@/lib/supabase/server', () => ({
  createEditorClient: vi.fn(async () => {
    // Records every filter call, so the tests see what the page asked api.entry_list for.
    const record = (method: string) => (...args: unknown[]) => {
      rows.calls.push([method, ...args]);
      return query;
    };
    // A head-only count (the status tabs): its own filters, answered from rows.counts by the status they name.
    const countQuery = () => {
      const filters: unknown[][] = [];
      rows.countCalls.push(filters);
      const keep = (method: string) => (...args: unknown[]) => {
        filters.push([method, ...args]);
        return builder;
      };
      const status = () => {
        const eq = filters.find((f) => f[0] === 'eq' && f[1] === 'status')?.[2] as string;
        return eq === 'draft' ? (filters.some((f) => f[0] === 'not') ? 'unpublished' : 'draft') : eq;
      };
      const builder = {
        eq: keep('eq'), is: keep('is'), ilike: keep('ilike'), not: keep('not'),
        then: (resolve: (v: unknown) => void) => resolve({ count: rows.counts[status()] ?? null, error: rows.counts[status()] === null ? { code: 'x' } : null }),
      };
      return builder;
    };
    const query = {
      select: (...args: unknown[]) => ((args[1] as { head?: boolean } | undefined)?.head ? countQuery() : record('select')(...args)), eq: record('eq'), is: record('is'), ilike: record('ilike'), not: record('not'), order: record('order'),
      limit: async (...args: unknown[]) => {
        rows.calls.push(['limit', ...args]);
        return { data: rows.error ? null : rows.data, error: rows.error };
      },
      range: async (...args: unknown[]) => {
        rows.calls.push(['range', ...args]);
        return { data: rows.error ? null : rows.data, error: rows.error };
      },
    };
    // The site's address (tenant_sites), for a row's "Afrita slóð": none here, and not recorded.
    const sites = { select: () => sites, eq: () => sites, order: () => sites, limit: async () => ({ data: [], error: null }) };
    // An entry's history and publishing state, read for its form: none here, and not recorded.
    const none = { select: () => none, eq: () => none, in: () => none, order: () => none, limit: async () => ({ data: [], error: null }), maybeSingle: async () => ({ data: null, error: null }) };
    return {
      auth: {
        getUser: async () => {
          rows.getUser += 1;
          return { data: { user: rows.user }, error: rows.user ? null : { name: 'AuthSessionMissingError' } };
        },
      },
      rpc: async (name: string, args: unknown) => {
        rows.rpcs.push({ name, args });
        if (name === 'changes_since_visit') return rows.changes === null ? { data: null, error: { code: 'x' }, status: 500 } : { data: rows.changes, error: null, status: 200 };
        return { data: name === 'entry_detail_by_id' ? rows.detail : name === 'entry_history' ? HISTORY : null, error: null, status: 200 };
      },
      from: (table: string) => {
        rows.tables.push(table);
        if (table === 'draft_asset_refs') {
          const refs = {
            select: (...args: unknown[]) => (rows.mediaCalls.push(['select', ...args]), refs),
            eq: (...args: unknown[]) => (rows.mediaCalls.push(['eq', ...args]), refs),
            limit: async () => ({ data: rows.media, error: null }),
          };
          return refs;
        }
        return table === 'tenant_sites' ? sites : table === 'entry_list' ? query : none;
      },
    };
  }),
}));
const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme', name: 'Acme', status: 'active' as 'active' | 'suspended' };
const tenancy = vi.hoisted(() => ({ tenant: null as unknown }));
vi.mock('@/lib/tenant', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/tenant')>()), currentTenant: vi.fn(async () => tenancy.tenant) }));
const structure = vi.hoisted(() => ({ views: undefined as string[] | undefined, whole: false, singleton: false, orderBy: 'date', known: true, dated: false, media: false, detail: false }));
vi.mock('@/modules/registry', () => ({
  getType: () => (structure.known ? { name: 'news', label: 'Fréttir', version: 1, orderBy: structure.orderBy, preview: { title: 'title', ...(structure.media ? { media: 'image' } : {}), ...(structure.detail ? { detail: 'job' } : {}) }, fields: { title: { label: 'Titill' }, image: { label: 'Mynd', kind: 'image' }, job: { label: 'Starfsheiti', kind: 'text' }, ...(structure.dated ? { date: { label: 'Dagsetning', kind: 'date' } } : {}) } } : undefined),
  getModule: () => ({ branding: {}, structure: [{ type: 'news', label: 'Fréttir', singleton: structure.singleton, ...(structure.views ? { views: structure.views } : {}), ...(structure.whole ? { picture: 'whole' } : {}) }], site: {} }),
}));

// The row picture loads in the browser; here it shows which file it was given.
vi.mock('@/editor/EntryThumb', () => ({ useEntryPictures: () => ({ of: () => null }), EntryPicture: ({ assetId, whole }: { assetId: string | null; whole?: boolean }) => <i data-thumb={assetId ?? ''} data-whole={whole ? '' : undefined} /> }));

const { default: EntryListPage, generateMetadata } = await import('../page');

const page = (searchParams: Record<string, string | string[]> = {}) => EntryListPage({ params: Promise.resolve({ tenant: 'acme', type: 'news' }), searchParams: Promise.resolve(searchParams) });
const render = async (searchParams: Record<string, string | string[]> = {}) => renderToStaticMarkup(await page(searchParams));

const ENTRY_ID = '00000000-0000-4000-8000-0000000000e1';
const detail = (over: Record<string, unknown> = {}) => ({
  tenant_id: TENANT.id, type: 'news', slug: null, data: { title: 'Um okkur' }, schema_version: 1, draft_version: 3, published_draft_version: null, first_published_at: null, status: 'draft', singleton: true, ...over,
});

// A day in the year of the dates below: a time is said without its year only in the year it is read (icelandic-date.ts).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00Z') });
  structure.singleton = false;
  structure.orderBy = 'date';
  structure.known = true;
  structure.dated = false;
  structure.media = false;
  structure.detail = false;
  rows.counts = { draft: 0, published: 0, changed: 1, unpublished: 0 };
  rows.countCalls = [];
  rows.media = [];
  rows.mediaCalls = [];
  rows.changes = [];
  tenancy.tenant = { ...TENANT };
  Object.assign(rows, { error: null, tables: [], rpcs: [], detail: detail(), user: { id: 'u1' }, getUser: 0 });
  rows.calls = [];
  rows.data = [{ id: '00000000-0000-4000-8000-0000000000e1', slug: null, title: 'Frétt', status: 'draft', updated_at: '2026-11-03T12:00:00Z' }];
});
afterEach(() => void vi.useRealTimers());

describe('the entry list', () => {
  // Decision 117.13: a list is a visit, or nothing would ever stop being new; and „back“ reads it again.
  it('notes the reader’s visit, and has a stamp of its own at each drawing', async () => {
    const [first, second] = [await render(), await render()];
    expect(first).toContain('data-note-visit="u1"');
    expect(/data-kept="([^"]+)"/.exec(first)![1]).not.toBe(/data-kept="([^"]+)"/.exec(second)![1]);
  });

  // Task 31 spec-quality r1: below 768 px the table is restyled as stacked blocks (app/styles),
  // which makes some screen readers (Safari/VoiceOver) drop the table semantics. Explicit roles
  // keep them at every width.
  it('states its table roles explicitly, so stacked rows at phone width stay a table', async () => {
    const html = await render();
    expect(html).toMatch(/<table[^>]*role="table"/);
    expect(html.match(/<thead[^>]*role="rowgroup"/g)).toHaveLength(1);
    expect(html.match(/<tbody[^>]*role="rowgroup"/g)).toHaveLength(1);
    expect(html.match(/<tr[^>]*role="row"/g)).toHaveLength(2);
    expect(html.match(/<th[^>]*role="columnheader"/g)).toHaveLength(3);
    expect(html.match(/<td[^>]*role="cell"/g)).toHaveLength(3);
  });
});

describe('the mark on an entry somebody else has changed (decision 117.13)', () => {
  const change = { entry_id: '00000000-0000-4000-8000-0000000000e1', saved_by: 'b', saved_at: '2026-11-03T12:00:00Z' };

  it('stands on that row alone, and says when, and names nobody, before the names are read', async () => {
    rows.data = [...rows.data, { id: '00000000-0000-4000-8000-0000000000e2', slug: null, title: 'Önnur', status: 'draft', updated_at: '2026-11-03T12:00:00Z' }];
    rows.changes = [change];
    const html = await render();
    expect(html.match(/class="changed-dot"/g)).toHaveLength(1);
    expect(html).toContain('Síðast breytt 3. nóv. kl. 12:00');
    expect(html).not.toContain(t.home.otherEditor);
  });

  it('is not there when the read fails, and the list is as it was', async () => {
    rows.changes = null;
    const html = await render();
    expect(html).not.toContain('changed-dot');
    expect(html).toContain('Frétt');
  });
});

describe('what the page answers', () => {
  it.each([false, true])('404 for a tenant the editor cannot see (singleton: %s)', async (singleton) => {
    structure.singleton = singleton;
    tenancy.tenant = null;
    await expect(page()).rejects.toThrow('NOT_FOUND');
    expect(rows.tables).toEqual([]);
  });

  it.each([false, true])('404 for a type that is not in the module (singleton: %s)', async (singleton) => {
    structure.singleton = singleton;
    structure.known = false;
    await expect(page()).rejects.toThrow('NOT_FOUND');
    expect(rows.tables).toEqual([]);
  });

  it.each([false, true])('nothing for an inactive tenant, and nothing is read (singleton: %s)', async (singleton) => {
    structure.singleton = singleton;
    tenancy.tenant = { ...TENANT, status: 'suspended' };
    expect(await page()).toBeNull();
    expect(rows.tables).toEqual([]);
    expect(rows.rpcs).toEqual([]);
    expect(rows.getUser).toBe(0);
  });

  it('does not prefetch the entries its rows link to', async () => {
    const html = await render();
    expect(html).toMatch(new RegExp(`<a(?=[^>]*href="/t/acme/news/${ENTRY_ID}")(?=[^>]*data-prefetch="false")`));
    // The filter's own link is an ordinary one.
    expect(await render({ status: 'draft' })).toMatch(/<a(?=[^>]*href="\/t\/acme\/news")(?![^>]*data-prefetch)[^>]*>Hreinsa síu/);
  });
});

describe('a singleton type (M2-09; spec §10.1)', () => {
  beforeEach(() => {
    structure.singleton = true;
    rows.data = [{ id: ENTRY_ID }];
  });

  it("shows its one entry's form at the type's address: no list, no \"new entry\", no opening step", async () => {
    const html = await render();
    expect(html).toContain(`data-form="${ENTRY_ID}"`);
    expect(html).toContain('data-user="u1"');
    expect(html).toContain('data-trashable="false"');
    expect(html).not.toContain('data-open-singleton');
    expect(html).not.toContain('<table');
    expect(html).not.toContain('data-new-entry');
  });

  it("finds the entry as the database's function does: the tenant's live entry of the type", async () => {
    await render();
    expect(rows.calls).toEqual([
      ['select', 'id'],
      ['eq', 'tenant_id', TENANT.id],
      ['eq', 'type', 'news'],
      ['is', 'archived_at', null],
      ['limit', 2],
    ]);
  });

  it('only reads: the functions it calls are the reads of that entry, its history, the switches for automatic releases and sending again and the entries that refer to it, and Auth is asked once', async () => {
    await render();
    expect(rows.rpcs).toEqual([
      { name: 'entry_detail_by_id', args: { p_entry_id: ENTRY_ID } },
      { name: 'entry_history', args: { p_tenant_id: TENANT.id, p_entry_id: ENTRY_ID, p_before_at: null, p_before_id: null, p_limit: 100 } },
      { name: 'feature_enabled', args: { p_feature: 'shared_releases', p_tenant_id: TENANT.id } },
      { name: 'feature_enabled', args: { p_feature: 'send_again', p_tenant_id: TENANT.id } },
      { name: 'feature_enabled', args: { p_feature: 'scheduled_withdrawal', p_tenant_id: TENANT.id } },
      { name: 'feature_enabled', args: { p_feature: 'scheduled_publishing', p_tenant_id: TENANT.id } },
      { name: 'entry_uses', args: { p_entry_id: ENTRY_ID } },
      { name: 'feature_enabled', args: { p_feature: 'shared_preview', p_tenant_id: TENANT.id } },
    ]);
    expect(rows.getUser).toBe(1);
  });

  it('says so after a restore from the history, which reopens this address with the version restored', async () => {
    expect(await render()).toContain('data-restored="null"');
    expect(await render({ restored: 'rev-1' })).toContain('data-restored="2026-12-21T16:31:00Z"');
  });

  it('sends a signed-out editor to /login rather than showing a form', async () => {
    rows.user = null;
    await expect(page()).rejects.toThrow('REDIRECT /login');
  });

  it('without an entry yet, hands over to the opening step, and calls no function at all', async () => {
    rows.data = [];
    const html = await render();
    expect(html).toContain('data-open-singleton="news"');
    expect(html).not.toContain('data-form');
    expect(html).not.toContain('<table');
    expect(html).not.toContain('data-new-entry');
    expect(html).toContain('<h1>Fréttir</h1>');
    expect(rows.rpcs).toEqual([]);
    expect(rows.tables).toEqual(['entry_list']);
  });

  it('hands over as well when the type has several live entries (none is then the singleton), and when Auth says nothing', async () => {
    rows.data = [{ id: ENTRY_ID }, { id: '00000000-0000-4000-8000-0000000000e2' }];
    rows.user = null;
    const html = await render();
    expect(html).toContain('data-open-singleton="news"');
    expect(rows.rpcs).toEqual([]);
  });

  it.each([
    ['is gone by the time it is read', null],
    ['is in the trash by then', detail({ status: 'archived' })],
    ["is another tenant's", detail({ tenant_id: '00000000-0000-4000-8000-0000000000f2' })],
    ["is another type's", detail({ type: 'events' })],
    ['is an ordinary entry, not marked a singleton', detail({ singleton: false })],
    ['comes from a database that does not say (before 20261211120100)', detail({ singleton: undefined })],
  ])('hands over when the entry %s: nothing of it is shown', async (_case, row) => {
    rows.detail = row;
    const html = await render();
    expect(html).toContain('data-open-singleton="news"');
    expect(html).not.toContain('data-form');
    expect(html).not.toContain('Um okkur');
  });

  it('throws a database error, never reading it as "no entry yet"', async () => {
    rows.error = { code: '57014' };
    await expect(page()).rejects.toThrow('entry_list: 57014');
  });

  it('names the page by its label without reading anything', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ tenant: 'acme', type: 'news' }) });
    expect(metadata.title).toBe('Fréttir | Vefstjórn');
    expect(rows.tables).toEqual([]);
    expect(rows.rpcs).toEqual([]);
    expect(rows.getUser).toBe(0);
  });
});

describe('an ordinary type', () => {
  it('keeps its list and button, and reads no entry', async () => {
    const html = await render();
    expect(html).toContain('<table');
    expect(html).toContain('data-new-entry');
    expect(html).not.toContain('data-open-singleton');
    expect(html).not.toContain('data-form');
    // The one call is a read: what others changed since the visit, for the dots.
    expect(rows.rpcs.map((r) => r.name)).toEqual(['changes_since_visit']);
  });
});

describe('the entry list search and status filter (M2-10)', () => {
  it('without search params lists the type\'s entries that are not in the trash', async () => {
    await render();
    expect(rows.calls).toContainEqual(['eq', 'tenant_id', TENANT.id]);
    expect(rows.calls).toContainEqual(['eq', 'type', 'news']);
    expect(rows.calls).toContainEqual(['is', 'archived_at', null]);
    expect(rows.calls.some(([m]) => m === 'ilike')).toBe(false);
  });

  it('applies the search and the status from the URL to the query', async () => {
    await render({ q: ' kaka ', status: 'unpublished' });
    expect(rows.calls).toContainEqual(['ilike', 'title', '%kaka%']);
    expect(rows.calls).toContainEqual(['eq', 'status', 'draft']);
    expect(rows.calls).toContainEqual(['not', 'first_published_at', 'is', null]);
    expect(rows.calls).not.toContainEqual(['is', 'archived_at', null]);
  });

  it('is a GET search form back to the list, showing the URL\'s state', async () => {
    const html = await render({ q: 'Brauð "ársins"', status: 'changed' });
    const form = html.match(/<form[^>]*>/)?.[0] ?? '';
    for (const attr of ['role="search"', 'aria-label="Leit og sía"', 'action="/t/acme/news"']) expect(form).toContain(attr);
    // Without a method a form is a GET, so it searches before the page's JavaScript has loaded; with it,
    // the search stays within the page (next/form; e2e/list-search.spec.ts).
    expect(form).not.toContain('method=');
    // How many matched is said when the page does not load again.
    expect(html).toMatch(/<p class="lede" aria-live="polite">1 færsla<\/p>/);
    expect(html).toMatch(/<label for="entry-search"[^>]*>Leita í titlum<\/label>/);
    const input = html.match(/<input id="entry-search"[^>]*>/)?.[0] ?? '';
    for (const attr of ['name="q"', 'type="search"', 'value="Brauð &quot;ársins&quot;"']) expect(input).toContain(attr);
    // The status in force goes with a new search.
    expect(html).toMatch(/<input type="hidden" name="status" value="changed"\/>/);
    // The statuses are links (StatusTabs), named by their nav; the one in force is aria-current, and each keeps the search.
    expect(html).toMatch(/<nav aria-label="Staða" class="tabs">/);
    expect(html).toMatch(/<a(?=[^>]*class="tab")(?=[^>]*href="\/t\/acme\/news\?q=Brau%C3%B0\+%22%C3%A1rsins%22&amp;status=changed")(?=[^>]*aria-current="true")[^>]*>Óbirtar breytingar <span class="tab-n">\d+<\/span><\/a>/);
    expect(html).toMatch(/<a(?=[^>]*class="tab")(?=[^>]*href="\/t\/acme\/news\?q=Brau%C3%B0\+%22%C3%A1rsins%22&amp;status=unpublished")(?![^>]*aria-current)[^>]*>Tekið af vef <span class="tab-n">\d+<\/span><\/a>/);
  });

  it('offers every status in the filter, and "all" first; the trash is not one of them (H2)', async () => {
    const html = await render();
    const tabs = [...html.matchAll(/<a(?=[^>]*class="tab")[^>]*href="([^"]*)"/g)].map((m) => m[1]);
    expect(tabs).toEqual(['/t/acme/news', '/t/acme/news?status=draft', '/t/acme/news?status=published', '/t/acme/news?status=changed', '/t/acme/news?status=unpublished']);
    expect(html).toMatch(/<a(?=[^>]*class="tab")(?=[^>]*href="\/t\/acme\/news")(?=[^>]*aria-current="true")[^>]*>Allar <span class="tab-n">\d+<\/span><\/a>/);
  });

  it('offers to clear the filter only while one is applied', async () => {
    expect(await render()).not.toContain('Hreinsa síu');
    expect(await render({ status: 'draft' })).toMatch(/<a href="\/t\/acme\/news"[^>]*>Hreinsa síu<\/a>/);
  });

  it('says that nothing matched, not that there are no entries, when a filter finds none', async () => {
    rows.data = [];
    expect(await render()).toContain('Engar færslur ennþá.');
    const filtered = await render({ q: 'ekkert' });
    expect(filtered).toContain('Engar færslur passa við leitina.');
    expect(filtered).not.toContain('Engar færslur ennþá.');
  });

  it('ignores an unknown status, the old archived filter included (H2)', async () => {
    await render({ status: 'archived' });
    expect(rows.calls).toContainEqual(['is', 'archived_at', null]);
    expect(rows.calls.some(([m, c]) => m === 'eq' && c === 'status')).toBe(false);
    await render({ status: 'deleted' });
    expect(rows.calls).toContainEqual(['is', 'archived_at', null]);
    expect(rows.calls.some(([m, c]) => m === 'eq' && c === 'status')).toBe(false);
  });
});

describe('a manually ordered type (A12; spec §5.1)', () => {
  beforeEach(() => {
    structure.orderBy = 'manual';
    rows.data = [
      { id: '00000000-0000-4000-8000-0000000000e1', slug: null, title: 'Fyrst', status: 'published', updated_at: '2026-11-03T12:00:00Z' },
      { id: '00000000-0000-4000-8000-0000000000e2', slug: null, title: 'Næst', status: 'draft', updated_at: '2026-11-04T12:00:00Z' },
    ];
  });

  it("lists the entries in the editors' order, not by last change", async () => {
    await render();
    const orders = rows.calls.filter(([m]) => m === 'order');
    expect(orders).toEqual([
      ['order', 'order_position', { ascending: true }],
      ['order', 'id', { ascending: true }],
    ]);
  });

  it('shows the order column with a handle and move buttons on each row, and the help text', async () => {
    const html = await render();
    expect(html).toContain('entry-table ordered');
    expect(html).toContain('Færa „Fyrst“: dragðu, eða notaðu örvalyklana upp og niður');
    expect(html).toContain('Færa „Fyrst“ niður');
    expect(html).toContain('Færa „Næst“ upp');
    expect(html).toContain('Færslurnar birtast á vefnum í þessari röð.');
    expect(html.match(/<th[^>]*role="columnheader"/g)).toHaveLength(4);
    expect(html.indexOf('Fyrst')).toBeLessThan(html.indexOf('Næst'));
  });

  it('keeps the search and the status filter, and says the moves are among the rows shown', async () => {
    const html = await render({ q: 'fyr', status: 'published' });
    expect(rows.calls).toContainEqual(['ilike', 'title', '%fyr%']);
    expect(rows.calls).toContainEqual(['eq', 'status', 'published']);
    expect(rows.calls.filter(([m]) => m === 'order')[0]).toEqual(['order', 'order_position', { ascending: true }]);
    expect(html).toContain('Aðeins færslur sem passa við leitina eru sýndar.');
  });

  it('a type ordered by a field keeps its list by last change', async () => {
    structure.orderBy = 'date';
    const html = await render();
    expect(rows.calls.filter(([m]) => m === 'order')).toEqual([['order', 'updated_at', { ascending: false, nullsFirst: false }], ['order', 'id', { ascending: true }]]);
    expect(html).not.toContain('data-handle');
  });
});

describe('the order of a list, and more of it (NV-02, NV-05)', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, slug: null, title: `F${i}`, status: 'published', updated_at: '2026-11-03T12:00:00Z' }));
  const orders = () => rows.calls.filter(([m]) => m === 'order');
  const heading = (html: string, name: string) => new RegExp(`<th [^>]*aria-label="${name}"[^>]*>.*?</th>`).exec(html)?.[0] ?? '';
  beforeEach(() => {
    structure.orderBy = 'date';
    rows.data = many(2);
    rows.counts = { draft: 0, published: 2, changed: 0, unpublished: 0 };
  });

  it('says which order is in force, and each heading leads to its own or turns it', async () => {
    const html = await render({ q: 'f' });
    expect(heading(html, 'Breytt')).toContain('aria-sort="descending"');
    expect(heading(html, 'Breytt')).toContain('href="/t/acme/news?q=f&amp;sort=updated-asc"');
    expect(heading(html, 'Titill')).not.toContain('aria-sort');
    expect(heading(html, 'Titill')).toContain('href="/t/acme/news?q=f&amp;sort=title-asc"');
    const sorted = await render({ sort: 'title-asc' });
    expect(heading(sorted, 'Titill')).toContain('aria-sort="ascending"');
    expect(heading(sorted, 'Titill')).toContain('sort=title-desc');
    // The list's own order has no words in its address.
    expect(heading(sorted, 'Breytt')).toContain('href="/t/acme/news"');
  });

  it('asks for the order chosen, by the Icelandic column', async () => {
    await render({ sort: 'title-desc' });
    expect(orders()).toEqual([['order', 'title_order', { ascending: false, nullsFirst: false }], ['order', 'id', { ascending: true }]]);
  });

  it('keeps the order through the tabs, the search, the clearing and the menu', async () => {
    const html = await render({ q: 'f', sort: 'status-asc', page: '2' });
    expect(html).toContain('href="/t/acme/news?q=f&amp;status=draft&amp;sort=status-asc"');
    expect(html).toMatch(/<a href="\/t\/acme\/news\?sort=status-asc"[^>]*>Hreinsa síu/);
    expect(html).toMatch(/<select id="entry-sort" name="sort">.*<option value="status-asc" selected="">Staða, uppköst fyrst<\/option>/);
  });

  it('the menu names every order, the list\'s own first', async () => {
    const options = [...(await render()).matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]);
    expect(options).toEqual([
      ['updated-desc', 'Breytt, nýjast fyrst'],
      ['title-asc', 'Titill, A–Ö'],
      ['title-desc', 'Titill, Ö–A'],
      ['status-asc', 'Staða, uppköst fyrst'],
      ['status-desc', 'Staða, birtar fyrst'],
      ['updated-asc', 'Breytt, elst fyrst'],
    ]);
  });

  it('a list ordered by hand, shown in another order, can\'t be moved in, and says how to see its own', async () => {
    structure.orderBy = 'manual';
    const html = await render({ sort: 'title-asc' });
    expect(orders()[0]).toEqual(['order', 'title_order', { ascending: true, nullsFirst: false }]);
    expect(html).not.toContain('data-handle');
    expect(html).not.toContain(t.entries.order.help);
    expect(html).toContain(t.entries.sort.notSiteOrder);
    expect(html).toMatch(/<a href="\/t\/acme\/news"[^>]*>Sýna röðina á vefnum/);
    const own = await render();
    expect(own).toContain('data-handle');
    expect(own).not.toContain(t.entries.sort.notSiteOrder);
    expect(own).toContain('<option value="" selected="">Sýna röðina á vefnum</option>');
    expect(own).not.toContain('aria-sort');
  });

  it('shows 200 rows and the way to more, all the rows of the pages before with them', async () => {
    rows.data = many(200);
    rows.counts = { draft: 0, published: 450, changed: 0, unpublished: 0 };
    const html = await render({ sort: 'title-asc' });
    expect(rows.calls).toContainEqual(['range', 0, 199]);
    expect(html).toMatch(/<a href="\/t\/acme\/news\?sort=title-asc&amp;page=2"[^>]*>Sýna fleiri<\/a>/);
    rows.data = many(400);
    expect(await render({ page: '2' })).toContain('page=3');
    expect(rows.calls).toContainEqual(['range', 0, 399]);
    rows.data = many(450);
    expect(await render({ page: '3' })).not.toContain('Sýna fleiri');
  });

  it('offers no more when the rows are all there, also where a count failed or is a moment ahead', async () => {
    rows.counts = { draft: 0, published: 3, changed: 0, unpublished: 0 };
    expect(await render()).not.toContain('Sýna fleiri');
    rows.counts = { draft: null, published: 2, changed: 0, unpublished: 0 };
    expect(await render()).not.toContain('Sýna fleiri');
    rows.data = many(200);
    expect(await render()).toContain('Sýna fleiri');
  });

  it('at 1,000 rows says that only those are shown', async () => {
    rows.data = many(1000);
    rows.counts = { draft: 0, published: 1200, changed: 0, unpublished: 0 };
    const html = await render({ page: '9' });
    expect(rows.calls).toContainEqual(['range', 0, 999]);
    expect(html).not.toContain('Sýna fleiri');
    expect(html).toContain('Aðeins fyrstu 1000 færslurnar eru sýndar.');
  });
});

describe('the date column of a type ordered by a date', () => {
  it('shows the date field\'s label and each entry\'s date, and nothing for an entry without one', async () => {
    structure.dated = true;
    rows.data = [
      { id: '00000000-0000-4000-8000-0000000000d1', slug: null, title: 'Með dagsetningu', status: 'draft', sort_at: '2026-12-11T00:00:00+00:00', updated_at: '2026-11-03T12:00:00Z' },
      { id: '00000000-0000-4000-8000-0000000000d2', slug: null, title: 'Án dagsetningar', status: 'draft', sort_at: null, updated_at: '2026-11-03T12:00:00Z' },
    ];
    const html = await render();
    expect(html).toMatch(/<th role="columnheader" class="w-date" aria-label="Dagsetning"><a [^>]*>Dagsetning/);
    expect(html).toMatch(/<time class="num" dateTime="2026-12-11T00:00:00\+00:00">11\. des\. 2026<\/time>/);
    expect(html.match(/<td role="cell" class="c-date">/g)).toHaveLength(2);
  });

  it('has no date column for a type not ordered by a date, a manual one included', async () => {
    structure.dated = false;
    expect(await render()).not.toContain('w-date');
    structure.dated = true;
    structure.orderBy = 'manual';
    expect(await render()).not.toContain('w-date');
  });
});

describe('the status tabs\' counts and the summary line', () => {
  it('counts each status under the search in force, by the list\'s own filter, and "Allar" is their sum', async () => {
    rows.counts = { draft: 3, published: 7, changed: 2, unpublished: 1 };
    const html = await render({ q: 'kaka' });
    expect(rows.countCalls).toHaveLength(4);
    for (const filters of rows.countCalls) {
      expect(filters).toContainEqual(['eq', 'tenant_id', TENANT.id]);
      expect(filters).toContainEqual(['eq', 'type', 'news']);
      expect(filters).toContainEqual(['ilike', 'title', '%kaka%']);
    }
    expect(html).toMatch(/>Allar <span class="tab-n">13<\/span><\/a>/);
    expect(html).toMatch(/>Uppkast <span class="tab-n">3<\/span><\/a>/);
    expect(html).toMatch(/>Tekið af vef <span class="tab-n">1<\/span><\/a>/);
  });

  it('says how many entries the list holds, in the singular for 1, 21 …, and how many it shows when cut', async () => {
    rows.counts = { draft: 0, published: 1, changed: 0, unpublished: 0 };
    expect(await render()).toContain('<p class="lede" aria-live="polite">1 færsla</p>');
    rows.counts = { draft: 0, published: 14, changed: 0, unpublished: 0 };
    expect(await render()).toContain('<p class="lede" aria-live="polite">14 færslur</p>');
    // A count a moment apart from the rows is not a cut list.
    rows.counts = { draft: 0, published: 2, changed: 0, unpublished: 0 };
    expect(await render()).toContain('<p class="lede" aria-live="polite">2 færslur</p>');
    // Under a status, the summary is that status's count.
    rows.counts = { draft: 5, published: 14, changed: 0, unpublished: 0 };
    expect(await render({ status: 'draft' })).toContain('<p class="lede" aria-live="polite">5 færslur</p>');
    // The list's 200 rows, of more.
    rows.data = Array.from({ length: 200 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, slug: null, title: `F${i}`, status: 'published', updated_at: '2026-11-03T12:00:00Z' }));
    rows.counts = { draft: 0, published: 240, changed: 0, unpublished: 3 };
    expect(await render()).toContain('<p class="lede" aria-live="polite">Sýni 200 af 243 færslum</p>');
    rows.counts = { draft: 0, published: 240, changed: 0, unpublished: 1 };
    expect(await render()).toContain('<p class="lede" aria-live="polite">Sýni 200 af 241 færslu</p>');
  });

  it('adds what waits, in the singular for 1, 21 …, and leaves it out of a narrowed list', async () => {
    const part = (tone: string, text: string) => `<span class="lede-part" data-tone="${tone}">${text}</span>`;
    rows.counts = { draft: 2, published: 9, changed: 1, unpublished: 0 };
    expect(await render()).toContain(`12 færslur${part('warning', '1 með óbirtum breytingum')}${part('draft', '2 uppköst')}</p>`);
    rows.counts = { draft: 21, published: 0, changed: 0, unpublished: 0 };
    expect(await render()).toContain(`21 færsla${part('draft', '21 uppkast')}</p>`);
    expect(await render({ status: 'draft' })).not.toContain('lede-part');
    expect(await render({ q: 'kaka' })).not.toContain('lede-part');
  });

  it('shows no count and no summary when a count fails', async () => {
    rows.counts = { draft: null, published: 1, changed: 0, unpublished: 0 };
    const html = await render();
    expect(html).not.toContain('class="lede"');
    expect(html).toMatch(/>Allar<\/a>/);
    expect(html).toMatch(/>Birt <span class="tab-n">1<\/span><\/a>/);
  });
});

describe('the list picture (preview.media)', () => {
  it('reads each draft\'s file reference at the field\'s path and gives every row a picture box', async () => {
    structure.media = true;
    rows.media = [{ entry_id: '00000000-0000-4000-8000-0000000000e1', asset_id: '00000000-0000-4000-8000-0000000000a1' }];
    const html = await render();
    expect(rows.mediaCalls).toContainEqual(['eq', 'tenant_id', TENANT.id]);
    expect(rows.mediaCalls).toContainEqual(['eq', 'type', 'news']);
    expect(rows.mediaCalls).toContainEqual(['eq', 'path', '$."image"']);
    expect(html).toContain('<i data-thumb="00000000-0000-4000-8000-0000000000a1"></i>');
  });

  it('reads nothing and draws no box for a type without one', async () => {
    const html = await render();
    expect(rows.tables).not.toContain('draft_asset_refs');
    expect(html).not.toContain('row-thumb');
  });
});

describe('the contextual column (preview.detail)', () => {
  it('reads preview_detail and shows it under the field\'s label, as a column and as the line under the title', async () => {
    structure.detail = true;
    rows.data = [{ id: '00000000-0000-4000-8000-0000000000e1', slug: null, title: 'Anna', status: 'draft', updated_at: '2026-11-03T12:00:00Z', preview_detail: 'Landslagsarkitekt' }];
    const html = await render();
    expect(rows.calls.find((c) => c[0] === 'select')?.[1]).toContain('preview_detail');
    expect(html).toMatch(/<th role="columnheader" class="w-detail" aria-label="Starfsheiti"><a [^>]*>Starfsheiti/);
    expect(html).toContain('<td role="cell" class="c-detail">Landslagsarkitekt</td>');
    expect(html).toContain('<span class="row-detail">Landslagsarkitekt</span>');
  });

  it('has no column for a type without one', async () => {
    rows.data = [{ id: '00000000-0000-4000-8000-0000000000e1', slug: null, title: 'Anna', status: 'draft', updated_at: '2026-11-03T12:00:00Z', preview_detail: 'x' }];
    const html = await render();
    expect(html).not.toContain('w-detail');
    expect(html).not.toContain('row-detail');
  });
});

// Decision 103.3: which views a list has is its module's, and the one shown is the cookie's.
describe('the views of a list', () => {
  const row = { id: ENTRY_ID, slug: null, title: 'Ein', status: 'published', updated_at: '2026-11-03T12:00:00Z' };
  beforeEach(() => {
    rows.data = [row];
  });
  afterEach(() => {
    cookie.view = undefined;
    structure.views = undefined;
    structure.whole = false;
  });

  it('shows the cards’ pictures whole where the module says so, and only there', async () => {
    structure.views = ['cards'];
    expect(await render()).not.toContain('data-whole');
    structure.whole = true;
    expect(await render()).toContain('data-whole');
  });

  it('is a table without a switch for a module that names none, whatever the cookie says', async () => {
    cookie.view = 'grid';
    const html = await render();
    expect(html).toContain('<table');
    expect(html).not.toContain('class="views"');
  });

  it('is drawn in the first view, and in the remembered one when the module offers it', async () => {
    structure.views = ['table', 'grid'];
    expect(await render()).toContain('<table');
    cookie.view = 'grid';
    const html = await render();
    expect(html).toContain('class="tiles tiles-grid"');
    expect(html).not.toContain('<table');
    expect(html).toMatch(new RegExp(`aria-label="${t.library.view.grid}"[^>]*aria-pressed="true"`));
    cookie.view = 'cards';
    expect(await render()).toContain('<table');
  });

  it('reads the same from the database in either view', async () => {
    structure.views = ['table', 'grid'];
    const asked = async () => {
      rows.tables = [];
      rows.calls = [];
      rows.countCalls = [];
      await render();
      return { tables: rows.tables, calls: rows.calls, counts: rows.countCalls };
    };
    const table = await asked();
    cookie.view = 'grid';
    expect(await asked()).toEqual(table);
  });

  it('has no switch over an empty list', async () => {
    structure.views = ['table', 'grid'];
    rows.data = [];
    expect(await render()).not.toContain('class="views"');
  });
});

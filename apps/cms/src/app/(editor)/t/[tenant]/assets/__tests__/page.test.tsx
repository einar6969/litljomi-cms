import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, scroll: _scroll, ...rest }: { href: string; children: React.ReactNode; scroll?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme', name: 'Acme', status: 'active' as const };
const FILE = '00000000-0000-4000-8000-0000000000a1';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';

type Answer = { data: unknown; count?: number | null; error: { code: string } | null };
const db = vi.hoisted(() => ({
  summary: { data: { files: 2, bytes: 61_952, unused: 1 } as unknown, error: null as { code: string } | null },
  /** api.feature_enabled: the switch `shared_releases`, or a failure. */
  feature: { data: false as unknown, error: null as { code: string } | null } as { data: unknown; error: { code: string } | null } | 'throw',
  /** api.feature_enabled: the switch `asset_undo`. */
  undo: { data: false as unknown, error: null as { code: string } | null },
  /** api.feature_enabled: the switch `photo_request`, and the requests of a tenant that has it. */
  photos: false,
  requests: { data: [] as unknown[], error: null as { code: string } | null },
  /** api.asset_publication (stage 6): the files with recent activity, or the one file named. */
  publication: { data: [] as unknown[], error: null as { code: string } | null },
  list: { data: [] as unknown[], error: null as { code: string } | null },
  file: { data: null as unknown, error: null },
  usage: { data: [] as unknown[], error: null },
  status: { data: [] as unknown[], count: 0 as number | null, error: null as { code: string } | null },
  abandoned: { data: [] as unknown[], count: 0 as number | null, error: null },
  /** Every query: its table and the calls made on it. */
  queries: [] as { table: string; calls: unknown[][] }[],
  signed: [] as string[][],
}));

vi.mock('@/lib/supabase/server', () => ({
  createEditorClient: vi.fn(async () => ({
    rpc: (name: string, args: { p_feature?: string }) => {
      db.queries.push({ table: `rpc:${name}`, calls: [[args]] });
      const answer = async () => {
        if (name === 'asset_publication') return db.publication;
        if (name !== 'feature_enabled') return db.summary;
        if (args.p_feature === 'asset_undo') return db.undo;
        if (args.p_feature === 'photo_request') return { data: db.photos, error: null };
        if (db.feature === 'throw') throw new Error('fetch failed');
        return db.feature;
      };
      return { then: (resolve: (a: unknown) => unknown, reject: (e: unknown) => unknown) => answer().then(resolve, reject), select: () => answer() };
    },
    from(table: string) {
      const query = { table, calls: [] as unknown[][] };
      db.queries.push(query);
      const answer = (): Answer => {
        if (table === 'asset_usage') return db.usage;
        if (table === 'photo_request_list') return db.requests;
        if (table === 'publication_status') return db.status;
        if (table === 'entry_list') return db.abandoned;
        // A tab's head count (Phase C, M1): 7 files, 4 without alt text, 1 unused.
        if (query.calls[0]?.[0] === 'select' && query.calls[0]?.[1] === 'id') {
          const has = (column: string) => query.calls.some((c) => c[0] === 'is' && c[1] === column);
          return { data: null, count: has('missing_alt') ? 4 : has('in_use') ? 1 : 7, error: null };
        }
        return query.calls.some((c) => c[0] === 'eq' && c[1] === 'id') ? db.file : db.list;
      };
      const chain: Record<string, unknown> = {
        then: (resolve: (a: Answer) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(answer()).then(resolve, reject),
      };
      for (const method of ['select', 'eq', 'is', 'not', 'limit', 'ilike', 'order', 'in', 'range']) {
        chain[method] = (...args: unknown[]) => (query.calls.push([method, ...args]), chain);
      }
      chain.maybeSingle = async () => (query.calls.push(['maybeSingle']), answer());
      return chain;
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => (db.signed.push(paths), { data: paths.map((path) => ({ path, signedUrl: `https://signed/${path}`, error: null })), error: null }),
        createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://signed/${path}` }, error: null }),
      }),
    },
  })),
}));
vi.mock('@/lib/tenant', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/tenant')>()), currentTenant: vi.fn(async () => TENANT) }));
vi.mock('@/lib/auth/session', () => ({ currentUser: vi.fn(async () => ({ id: 'u1', email: 'a@b.is', name: null })) }));
vi.mock('@/app/(editor)/t/[tenant]/photo-actions', () => ({ openPhotoRequestAction: vi.fn() }));
vi.mock('@/modules/registry', () => ({
  getType: (_slug: string, type: string) => (type === 'news' ? { name: 'news', label: 'Frétt' } : undefined),
  // A module without documents (LB-32): the library is „Myndasafn“, as before.
  getModule: () => undefined,
}));

const { default: LibraryPage } = await import('../page');

const render = async (searchParams: Record<string, string | string[]> = {}) =>
  renderToStaticMarkup(await LibraryPage({ params: Promise.resolve({ tenant: 'acme' }), searchParams: Promise.resolve(searchParams) }));

const row = (n: number, o: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  filename: `mynd-${n}.jpg`,
  mime: 'image/jpeg',
  kind: 'image',
  width: 64,
  height: 48,
  bytes: 30_976,
  created_at: '2026-10-04T12:00:00Z',
  default_alt: null,
  thumb_path: `${TENANT.id}/x/thumb/480.webp`.replace('x', String(n)),
  ...o,
});

const listQuery = () => db.queries.find((q) => q.table === 'asset_list' && !q.calls.some((c) => c[0] === 'maybeSingle'))!;

beforeEach(() => {
  db.summary = { data: { files: 2, bytes: 61_952, unused: 1 }, error: null };
  db.feature = { data: false, error: null };
  db.undo = { data: false, error: null };
  db.publication = { data: [], error: null };
  db.photos = false;
  db.requests = { data: [], error: null };
  db.list = { data: [row(1), row(2, { default_alt: 'Brauð', thumb_path: null })], error: null };
  db.file = { data: null, error: null };
  db.usage = { data: [], error: null };
  db.status = { data: [], count: 0, error: null };
  db.abandoned = { data: [], count: 0, error: null };
  db.queries = [];
  db.signed = [];
});

describe('the photo requests in the library (MD-10)', () => {
  const request = (waiting: number) => ({ id: `r${waiting}`, waiting });
  const line = (html: string) => /data-testid="library-requests">(.*?)<\/p>/.exec(html)?.[1]?.replace(/<[^>]*>/g, '');

  it('offers nothing and reads no request where the switch is off', async () => {
    const html = await render();
    expect(html).not.toContain(t.photoRequests.ask);
    expect(line(html)).toBeUndefined();
    expect(db.queries.some((q) => q.table.startsWith('photo_'))).toBe(false);
  });

  it('offers to ask, and says what waits, else how many requests there are, with the way to them', async () => {
    db.photos = true;
    expect(await render()).toContain(t.photoRequests.ask);
    expect(line(await render())).toBeUndefined();
    db.requests.data = [request(0)];
    expect(line(await render())).toBe('1 myndabeiðni. Skoða');
    db.requests.data = [request(2), request(3)];
    const html = await render();
    expect(line(html)).toBe('5 aðsendar myndir til yfirferðar. Skoða');
    expect(html).toContain('href="/t/acme/assets/requests"');
  });

  it('says so when they could not be read', async () => {
    db.photos = true;
    db.requests = { data: [], error: { code: '57014' } };
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    expect(line(await render())).toBe(`${t.photoRequests.notRead} Skoða`);
  });
});

describe('the library page', () => {
  it("lists the tenant's files that are not taken out, newest first, the first 60 and one more", async () => {
    const html = await render();
    expect(html).toContain(`<h1>${t.library.title}</h1>`);
    // No file's panel open: the switch for automatic releases is asked (the badges) and the photo request's, the undo's is not.
    expect(db.queries.filter((q) => q.table === 'rpc:feature_enabled').map((q) => q.calls)).toEqual(['shared_releases', 'photo_request'].map((p_feature) => [[{ p_feature, p_tenant_id: TENANT.id }]]));
    expect(listQuery().calls).toEqual([
      ['select', 'id, filename:name, mime, kind, width, height, bytes, created_at, default_alt, thumb_path'],
      ['eq', 'tenant_id', TENANT.id],
      ['is', 'archived_at', null],
      ['order', 'created_at', { ascending: false }],
      ['order', 'id', { ascending: true }],
      ['range', 0, 60],
    ]);
    expect(db.queries.find((q) => q.table === 'rpc:asset_summary')?.calls).toEqual([[{ p_tenant_id: TENANT.id }]]);
    expect(html).toContain('mynd-1.jpg');
    expect(html).toContain('aria-label="mynd-2.jpg, Brauð"');
  });

  it('signs the listed thumbnails in one call and leaves a file without one to the browser', async () => {
    const html = await render();
    expect(db.signed).toEqual([[`${TENANT.id}/1/thumb/480.webp`]]);
    expect(html).toContain(`src="https://signed/${TENANT.id}/1/thumb/480.webp"`);
  });

  it('shows the summary line, and one toolbar of counted tabs, each a head count through the filter it applies', async () => {
    const html = await render({ q: 'brauð' });
    expect(html).toContain('2 skrár · 1 ónotuð · 60,5 KB');
    expect(html).toContain(t.library.dropHint);
    const counts = db.queries.filter((q) => q.table === 'asset_list' && q.calls[0]?.[1] === 'id');
    expect(counts.map((q) => q.calls)).toEqual(
      [[], [['is', 'missing_alt', true]], [['is', 'in_use', false]]].map((tab) => [
        ['select', 'id', { count: 'exact', head: true }],
        ['eq', 'tenant_id', TENANT.id],
        ['is', 'archived_at', null],
        ['ilike', 'search_text', '%brauð%'],
        ...tab,
      ]),
    );
    // The tabs keep the search; „Allar" is in force.
    expect(html).toContain(`<a href="/t/acme/assets?q=brau%C3%B0" class="tab" aria-current="true">${t.entries.filter.all} <span class="tab-n">7</span></a>`);
    expect(html).toContain(`href="/t/acme/assets?q=brau%C3%B0&amp;filter=missing-alt" class="tab">${t.library.filter.missingAlt} <span class="tab-n">4</span></a>`);
    expect(html).toContain(`href="/t/acme/assets?q=brau%C3%B0&amp;filter=unused" class="tab">${t.library.filter.unused} <span class="tab-n">1</span></a>`);
    // No „Sía" button: Enter searches, and the sort applies itself.
    expect(html).not.toContain('type="submit"');
    // An image without alt text is read with its card, never shown on it (Einar, 2026-12-28).
    expect(html.match(new RegExp(`<span class="sr-only" id="file-[0-9a-f-]+-alt">${t.editor.image.altMissing}</span>`, 'g'))).toHaveLength(1);
    expect(html).not.toContain('alt-missing');
  });

  it('applies the search, a filter and a sort from the URL, and keeps them in the links', async () => {
    const html = await render({ q: 'brauð', filter: 'missing-alt', sort: 'name', view: 'list' });
    expect(listQuery().calls).toContainEqual(['ilike', 'search_text', '%brauð%']);
    expect(listQuery().calls).toContainEqual(['is', 'missing_alt', true]);
    expect(listQuery().calls).toContainEqual(['order', 'name_order', { ascending: true }]);
    expect(html).toContain('<table role="table"');
    // Dates are written on the server, in Icelandic.
    expect(html).toContain('<time dateTime="2026-10-04T12:00:00Z">4. okt. 2026</time>');
    expect(html).toContain(`href="/t/acme/assets?q=brau%C3%B0&amp;filter=missing-alt&amp;sort=name&amp;view=list&amp;file=${row(1).id}"`);
    // The usage counts of the list view.
    expect(db.queries.find((q) => q.table === 'asset_usage')?.calls).toContainEqual(['in', 'asset_id', [row(1).id, row(2).id]]);
    expect(html).toContain(t.entries.filter.clear);
  });

  it('offers "Sýna fleiri" when there are more files, and reads every page up to the one asked for', async () => {
    db.list = { data: Array.from({ length: 121 }, (_, i) => row(i + 1)), error: null };
    const html = await render({ page: '2' });
    expect(listQuery().calls).toContainEqual(['range', 0, 120]);
    expect(html.match(/class="lib-card"/g)).toHaveLength(120);
    expect(html).toContain(`href="/t/acme/assets?page=3"`);
    expect(html).toContain(t.library.more);
  });

  it('says so when the last page it can show still has more', async () => {
    db.list = { data: Array.from({ length: 961 }, (_, i) => row(i + 1)), error: null };
    const html = await render({ page: '16' });
    expect(html).not.toContain(t.library.more);
    expect(html).toContain(t.library.capped.replace('{n}', '960'));
  });

  it('has one card with "Hlaða upp" for an empty library, and no toolbar', async () => {
    db.summary = { data: { files: 0, bytes: 0, unused: 0 }, error: null };
    db.list = { data: [], error: null };
    const html = await render();
    expect(html).toContain(t.library.empty);
    expect(html).not.toContain('role="search"');
    expect(html.match(new RegExp(`${t.library.upload}</button>`, 'g'))).toHaveLength(1);
  });

  it('says when no file matches, with a way to clear the search', async () => {
    db.list = { data: [], error: null };
    const html = await render({ q: 'ekkert' });
    expect(html).toContain(t.library.none);
    expect(html).toMatch(new RegExp(`<div class="card empty"><p>${t.library.none}</p><a href="/t/acme/assets"[^>]*>${t.entries.filter.clear}</a>`));
  });

  it("opens a file's details beside the files, with its usage linked to each entry", async () => {
    db.file = {
      data: { ...row(1), id: FILE, focal_x: null, focal_y: null, caption: 'Nýbakað', credit: null },
      error: null,
    };
    db.usage = { data: [{ entry_id: ENTRY, type: 'news', title: 'Ný frétt', in_draft: true, in_published: true }], error: null };
    const html = await render({ file: FILE });
    const fileQuery = db.queries.find((q) => q.table === 'asset_list' && q.calls.some((c) => c[0] === 'maybeSingle'))!;
    expect(fileQuery.calls).toContainEqual(['eq', 'id', FILE]);
    expect(fileQuery.calls).toContainEqual(['eq', 'tenant_id', TENANT.id]);
    expect(fileQuery.calls).toContainEqual(['is', 'archived_at', null]);
    expect(db.queries.find((q) => q.table === 'asset_usage')?.calls).toContainEqual(['eq', 'asset_id', FILE]);
    expect(html).toContain('class="lib has-panel"');
    expect(html).toContain('<h2 id="asset-panel-title" tabindex="-1" data-testid="asset-filename">mynd-1.jpg</h2>');
    expect(html).toContain(`href="/t/acme/news/${ENTRY}"`);
    expect(html).toContain(t.library.detail.nextPublish);
    expect(html).toContain(`href="/t/acme/assets/${FILE}/original"`);
    // The entry has no publish request on record: nothing proves it live, so the pill never says so (§7.4).
    expect(html).not.toContain(t.library.usage.live);
  });

  it("asks the tenant's switch for automatic releases once, and says „within minutes“ only when it is on", async () => {
    db.file = { data: { ...row(1), id: FILE, focal_x: null, focal_y: null, caption: null, credit: null }, error: null };
    db.usage = { data: [{ entry_id: ENTRY, type: 'news', title: 'Ný frétt', in_draft: false, in_published: true }], error: null };
    const switchQueries = () => db.queries.filter((q) => q.table === 'rpc:feature_enabled');

    db.feature = { data: true, error: null };
    let html = await render({ file: FILE });
    expect(switchQueries()).toEqual([
      { table: 'rpc:feature_enabled', calls: [[{ p_feature: 'shared_releases', p_tenant_id: TENANT.id }]] },
      { table: 'rpc:feature_enabled', calls: [[{ p_feature: 'asset_undo', p_tenant_id: TENANT.id }]] },
      { table: 'rpc:feature_enabled', calls: [[{ p_feature: 'photo_request', p_tenant_id: TENANT.id }]] },
    ]);
    expect(html).toContain(t.library.detail.liveSoon);
    expect(html).not.toContain(t.library.detail.nextPublish);

    // Off, and every failure, is the old sentence.
    for (const feature of [{ data: false, error: null }, { data: null, error: { code: 'PGRST202' } }, 'throw'] as const) {
      db.feature = feature;
      db.queries = [];
      html = await render({ file: FILE });
      expect(switchQueries()).toHaveLength(3);
      expect(html).toContain(t.library.detail.nextPublish);
      expect(html).not.toContain(t.library.detail.liveSoon);
    }
  });

  it("badges a card whose change is on its way or late, only where the automatic releases are on, and reads the file's version before the file", async () => {
    const pending = { asset_id: row(1).id, version: 3, tracked: true, state: 'pending', changed_at: '2026-12-28T09:30:00Z', read_at: null, confirmed_at: null };
    const late = { ...pending, asset_id: row(2).id, state: 'problem' };
    db.publication = { data: [pending, late], error: null };
    db.feature = { data: true, error: null };
    let html = await render();
    expect(db.queries.find((q) => q.table === 'rpc:asset_publication')?.calls).toEqual([[{ p_tenant_id: TENANT.id }]]);
    expect(html.match(/data-badge="pending"/g)).toHaveLength(1);
    expect(html.match(/data-badge="problem"/g)).toHaveLength(1);
    expect(html).toContain(t.library.publication.badgePending);
    expect(html).toContain(`data-tip="${t.library.publication.badgeProblem}"`);
    // The card is described by its badge too.
    expect(html).toContain(`aria-describedby="file-${row(2).id}-meta file-${row(2).id}-badge"`);

    // Off, or a failed read: no badge.
    for (const [feature, publication] of [
      [{ data: false, error: null }, { data: [pending, late], error: null }],
      [{ data: true, error: null }, { data: null, error: { code: '42501' } }],
    ] as const) {
      db.feature = feature;
      db.publication = publication as unknown as typeof db.publication;
      html = await render();
      expect(html).not.toContain('data-badge');
    }

    // With a file open, its row is read first, by itself.
    db.feature = { data: true, error: null };
    db.publication = { data: [pending], error: null };
    db.file = { data: { ...row(1), id: FILE, focal_x: null, focal_y: null, caption: null, credit: null }, error: null };
    db.queries = [];
    await render({ file: FILE });
    const order = db.queries.map((q) => q.table);
    const ownRead = db.queries.findIndex((q) => q.table === 'rpc:asset_publication' && (q.calls[0]?.[0] as { p_asset_id?: string }).p_asset_id === FILE);
    const fileRead = db.queries.findIndex((q) => q.table === 'asset_list' && q.calls.some((c) => c[0] === 'eq' && c[1] === 'id'));
    expect(ownRead, order.join(' ')).toBeGreaterThanOrEqual(0);
    expect(ownRead).toBeLessThan(fileRead);
  });

  it('labels a file\'s use "on the site" only for an entry whose publish is confirmed live, and reads the proof as the overview does', async () => {
    db.file = { data: { ...row(1), id: FILE, focal_x: null, focal_y: null, caption: null, credit: null }, error: null };
    db.usage = { data: [{ entry_id: ENTRY, type: 'news', title: 'Ný frétt', in_draft: false, in_published: true }], error: null };
    const publish = {
      entry_id: ENTRY,
      action: 'publish',
      status: 'committed',
      requested_at: '2026-11-01T10:00:00Z',
      release_status: 'delivered',
      omitted: false,
      site_count: 1,
      sites_notified: 1,
      sites_live_ok: 0,
      sites_not_confirmed: 0,
      retries_exhausted: false,
      live_retrying: false,
      latest_action: 'publish',
      nothing_checked: false,
      sites_check_pending: 0,
      sites_check_unconfirmed: 0,
    };
    // Committed and delivered, the live check still running.
    db.status = { data: [publish], count: 1, error: null };
    let html = await render({ file: FILE });
    expect(html).toContain(t.publish.revalidated);
    expect(html).not.toContain(t.library.usage.live);
    expect(db.queries.some((q) => q.table === 'publication_status' && q.calls.some((c) => c[0] === 'eq' && c[1] === 'tenant_id' && c[2] === TENANT.id))).toBe(true);

    // The status read failed: never "on the site".
    db.status = { data: null as unknown as unknown[], count: null, error: { code: '57014' } };
    html = await render({ file: FILE });
    expect(html).not.toContain(t.library.usage.live);
    expect(html).toContain(t.library.detail.nextPublish);

    // Every site confirmed.
    db.status = { data: [{ ...publish, sites_live_ok: 1 }], count: 1, error: null };
    html = await render({ file: FILE });
    expect(html).toContain(t.library.usage.live);
  });

  it('shows no panel for a file it cannot find, and throws a database error with its code only', async () => {
    const html = await render({ file: FILE });
    expect(html).not.toContain('has-panel');
    db.list = { data: null as unknown as unknown[], error: { code: '57014' } };
    await expect(render()).rejects.toThrow('asset_list: 57014');
  });
});

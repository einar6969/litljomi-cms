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
    rpc: async (name: string, args: unknown) => {
      db.queries.push({ table: `rpc:${name}`, calls: [[args]] });
      if (name !== 'feature_enabled') return db.summary;
      if (db.feature === 'throw') throw new Error('fetch failed');
      return db.feature;
    },
    from(table: string) {
      const query = { table, calls: [] as unknown[][] };
      db.queries.push(query);
      const answer = (): Answer => {
        if (table === 'asset_usage') return db.usage;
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
vi.mock('@/modules/registry', () => ({
  // The file page names a use's type by its label.
  getType: (_slug: string, type: string) => (type === 'news' ? { name: 'news', label: 'Frétt' } : undefined),
  // A module without documents (LB-32): the library is „Myndasafn“, as before.
  getModule: () => undefined,
}));

const { default: AssetPage } = await import('../page');

const render = async () => renderToStaticMarkup(await AssetPage({ params: Promise.resolve({ tenant: 'acme', assetId: FILE }) }));

const file = {
  id: FILE, filename: 'mynd-1.jpg', mime: 'image/jpeg', kind: 'image', width: 64, height: 48, bytes: 30_976,
  created_at: '2026-10-04T12:00:00Z', default_alt: null, thumb_path: `${TENANT.id}/1/thumb/480.webp`,
  focal_x: null, focal_y: null, caption: null, credit: null,
};

beforeEach(() => {
  db.summary = { data: { files: 2, bytes: 61_952, unused: 1 }, error: null };
  db.feature = { data: false, error: null };
  db.list = { data: [], error: null };
  db.file = { data: file, error: null };
  // In an entry that is published: the page shows the note about when changes reach the site.
  db.usage = { data: [{ entry_id: ENTRY, type: 'news', title: 'Ný frétt', in_draft: false, in_published: true }], error: null };
  db.status = { data: [], count: 0, error: null };
  db.abandoned = { data: [], count: 0, error: null };
  db.queries = [];
  db.signed = [];
});

describe("a file's own page", () => {
  // The undo's switch (stage 6) is asked beside it, once.
  const switchQueries = (feature = 'shared_releases') =>
    db.queries.filter((q) => q.table === 'rpc:feature_enabled' && (q.calls[0]?.[0] as { p_feature?: string }).p_feature === feature);

  it("asks the tenant's switch for automatic releases once, with the editor's session, and says „within minutes“ only when it is on", async () => {
    db.feature = { data: true, error: null };
    const html = await render();
    expect(switchQueries()).toEqual([{ table: 'rpc:feature_enabled', calls: [[{ p_feature: 'shared_releases', p_tenant_id: TENANT.id }]] }]);
    expect(switchQueries('asset_undo')).toEqual([{ table: 'rpc:feature_enabled', calls: [[{ p_feature: 'asset_undo', p_tenant_id: TENANT.id }]] }]);
    expect(html).toContain(t.library.detail.liveSoon);
    expect(html).not.toContain(t.library.detail.nextPublish);
  });

  it('shows the old sentence when the switch is off, answers anything but true, fails, or throws', async () => {
    for (const feature of [{ data: false, error: null }, { data: 'true', error: null }, { data: null, error: null }, { data: null, error: { code: 'PGRST202' } }, 'throw'] as const) {
      db.feature = feature;
      db.queries = [];
      const html = await render();
      expect(switchQueries()).toHaveLength(1);
      expect(html).toContain(t.library.detail.nextPublish);
      expect(html).not.toContain(t.library.detail.liveSoon);
    }
  });
});

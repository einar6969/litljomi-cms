// „Myndabeiðnir“ as the server draws it (MD-10; decision 120): who sees it, what is read, and in which order.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/(editor)/t/[tenant]/photo-actions', () => ({}));
vi.mock('@/ui/TopBar', () => ({ TopBar: () => null }));
vi.mock('@/lib/auth/session', () => ({ currentUser: vi.fn(async () => ({ id: 'u1', email: 'a@b.is', name: null })) }));
const db = vi.hoisted(() => ({ on: true, status: 'active', requests: { data: [] as unknown[], error: null as { code: string } | null }, photos: {} as Record<string, unknown[] | null>, read: [] as string[] }));
vi.mock('@/lib/tenant', () => ({
  currentTenant: vi.fn(async (slug: string) => (slug === 'acme' ? { id: 't1', slug, name: 'Acme', status: db.status } : null)),
  isActive: (row: { status: string }) => row.status === 'active',
}));
vi.mock('@/lib/supabase/server', () => ({
  createEditorClient: vi.fn(async () => ({
    rpc: async () => ({ data: db.on, error: null }),
    from: (table: string) => {
      db.read.push(table);
      let request = '';
      const answer = () => (table === 'photo_request_list' ? db.requests : db.photos[request] === null ? { data: null, error: { code: '57014' } } : { data: db.photos[request] ?? [], error: null });
      const chain = {
        select: () => chain,
        order: () => chain,
        eq: (column: string, value: string) => ((request = column === 'request_id' ? value : request), chain),
        then: (resolve: (a: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(answer()).then(resolve, reject),
      };
      return chain;
    },
  })),
}));

const { default: RequestsPage } = await import('../page');
const page = (tenant = 'acme') => RequestsPage({ params: Promise.resolve({ tenant }) });
const render = async () => renderToStaticMarkup(await page());
const request = (id: string, waiting: number) => ({ id, asked: `Beiðni ${id}`, shape: null, min_width: null, min_height: null, made_on: '2026-12-31', last_day: '2027-01-14', open: true, waiting, places_left: 40, deleted_on: '2027-02-14' });
const photo = { id: 'p1', request_id: 'b', file_name: 'hus.jpg', sender_name: 'Jóna', mime: 'image/jpeg', bytes: 1, width: 1, height: 1, waiting_since: '2026-12-31T10:00:00Z', being_taken: false };

beforeEach(() => {
  Object.assign(db, { on: true, status: 'active', requests: { data: [], error: null }, photos: {}, read: [] });
});

describe('the page of the photo requests', () => {
  it('is not there for a tenant the editor is no member of, nor where the switch is off, and reads nothing then', async () => {
    await expect(page('other')).rejects.toThrow('NOT_FOUND');
    db.on = false;
    await expect(page()).rejects.toThrow('NOT_FOUND');
    expect(db.read).toEqual([]);
  });

  it('shows nothing of a suspended tenant', async () => {
    db.status = 'suspended';
    expect(await page()).toBeNull();
    expect(db.read).toEqual([]);
  });

  it('says that there are none, with the way to make one', async () => {
    const html = await render();
    expect(html).toContain(t.photoRequests.empty);
    expect(html).toContain(t.photoRequests.ask);
  });

  it('says that they could not be read, never that there are none', async () => {
    db.requests = { data: [], error: { code: '57014' } };
    const logged = vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    const html = await render();
    expect(html).toContain(t.photoRequests.notRead);
    expect(html).not.toContain(t.photoRequests.empty);
    expect(logged).toHaveBeenCalledOnce();
  });

  it('has those in which something waits first, the rest as they came', async () => {
    db.requests.data = [request('a', 0), request('b', 1), request('c', 0), request('d', 2)];
    db.photos = { b: [photo] };
    const html = await render();
    expect([...html.matchAll(/Beiðni (\w)</g)].map(([, id]) => id)).toEqual(['b', 'd', 'a', 'c']);
    expect(html).toContain('hus.jpg');
  });

  it('says of one request alone that its photos could not be read', async () => {
    db.requests.data = [request('a', 1), request('b', 1)];
    db.photos = { a: null, b: [photo] };
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    const html = await render();
    expect(html.split(t.photoRequests.notShownAll)).toHaveLength(2);
    expect(html).toContain('hus.jpg');
  });
});

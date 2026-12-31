import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// SV-02: who may see the help page, and what it reads. The tenant comes from api.my_tenants (mocked
// here as `currentTenant`), its tasks from its module (the real registry), and one switch from the
// database, which words two lines and fails closed.

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
}));
vi.mock('@/ui/TopBar', () => ({ TopBar: ({ title }: { title: string }) => <header data-top-bar={title} /> }));
type Tenant = { id: string; slug: string; name: string; status: 'active' | 'suspended' };
const tenants = vi.hoisted(() => ({ bySlug: new Map<string, Tenant>() }));
vi.mock('@/lib/tenant', () => ({
  currentTenant: vi.fn(async (slug: string) => tenants.bySlug.get(slug) ?? null),
  isActive: (row: { status: string } | null) => row?.status === 'active',
}));
const rpc = vi.hoisted(() => ({ calls: [] as unknown[][], answer: { data: true as unknown, error: null as unknown } }));
vi.mock('@/lib/supabase/server', () => ({
  createEditorClient: vi.fn(async () => ({
    rpc: async (...args: unknown[]) => {
      rpc.calls.push(args);
      return rpc.answer;
    },
    // Whether the tenant has a site that previews: only asked where the switch `shared_preview` is on.
    from: () => {
      const chain = { select: () => chain, eq: () => chain, not: () => chain, limit: async () => ({ data: [{ id: 'site' }], error: null }) };
      return chain;
    },
  })),
}));

const { default: HelpPage, generateMetadata } = await import('../help/page');
const { t } = await import('@/i18n/is');

const tenant = (slug: string, status: Tenant['status'] = 'active'): Tenant => ({ id: `id-${slug}`, slug, name: slug.toUpperCase(), status });
const page = (slug: string) => HelpPage({ params: Promise.resolve({ tenant: slug }) });
const render = async (slug: string) => renderToStaticMarkup(await page(slug));

beforeEach(() => {
  tenants.bySlug = new Map([
    ['dld', tenant('dld')],
    ['tort', tenant('tort')],
    ['plain', tenant('plain')],
    ['paused', tenant('paused', 'suspended')],
  ]);
  rpc.calls = [];
  rpc.answer = { data: true, error: null };
});

describe('the help page', () => {
  it('answers 404 for a tenant the editor is not a member of, before anything is read', async () => {
    await expect(page('other')).rejects.toThrow('NOT_FOUND');
    expect(rpc.calls).toEqual([]);
  });

  it('shows nothing of a suspended tenant: the layout says that it is closed', async () => {
    expect(await page('paused')).toBeNull();
    expect(rpc.calls).toEqual([]);
  });

  it('is titled „Hjálp“, as its heading is', async () => {
    expect(await generateMetadata({ params: Promise.resolve({ tenant: 'dld' }) })).toEqual({ title: 'Hjálp | Vefstjórn' });
    expect(await render('dld')).toContain(`<h1>${t.app.help}</h1>`);
  });

  it('shows a tenant the tasks its own module gives it', async () => {
    const figures = await render('dld');
    expect(figures).toContain('<section id="analytics"');
    expect(figures).toContain('<section id="documents"');
    const plainer = await render('tort');
    expect(plainer).not.toContain('id="analytics"');
    expect(plainer).not.toContain('id="documents"');
    expect(plainer).toContain('<section id="ordering"');
    const none = await render('plain');
    expect(none).not.toContain('id="ordering"');
    expect(none).toContain('<section id="publishing"');
  });

  it('asks once for each of the switches a line depends on, and words those lines by the answers', async () => {
    expect(await render('dld')).toContain(t.library.detail.liveSoon);
    expect(rpc.calls).toEqual(['shared_releases', 'scheduled_withdrawal', 'scheduled_publishing', 'link_check', 'shared_preview', 'photo_request'].map((p_feature) => ['feature_enabled', { p_feature, p_tenant_id: 'id-dld' }]));
    expect(await render('dld')).toContain('Ef færslan á að fara síðar');
    expect(await render('dld')).toContain('Ef færslan á að birtast síðar');
    expect(await render('dld')).toContain(t.links.lede);
    expect(await render('dld')).toContain(t.sharedPreview.menu);
    expect(await render('dld')).toContain('id="photo-requests"');
    rpc.answer = { data: false, error: null };
    expect(await render('dld')).toContain(t.library.detail.nextPublish);
    // A read that fails is "off": the page never says that a change reaches the site by itself unless it is known to.
    rpc.answer = { data: null, error: { code: 'XX000' } };
    const failed = await render('dld');
    expect(failed).toContain(t.library.detail.nextPublish);
    expect(failed).not.toContain(t.library.detail.liveSoon);
    expect(failed).not.toContain('Ef færslan á að fara síðar');
    expect(failed).not.toContain('Ef færslan á að birtast síðar');
    expect(failed).not.toContain(t.links.lede);
    expect(failed).not.toContain(t.sharedPreview.menu);
    expect(failed).not.toContain('id="photo-requests"');
  });
});

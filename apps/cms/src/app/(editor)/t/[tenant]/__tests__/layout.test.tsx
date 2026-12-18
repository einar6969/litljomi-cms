import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
}));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => ({})) }));
const session = vi.hoisted(() => ({ currentUser: vi.fn(async () => ({ id: 'user-id', email: 'ritstjori@example.is', name: null as string | null })) }));
vi.mock('@/lib/auth/session', () => session);
const tenants = vi.hoisted(() => ({ currentTenant: vi.fn() }));
// Only the tenant lookup is replaced; the `isActive` rule is the real one.
vi.mock('@/lib/tenant', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/tenant')>()), ...tenants }));

const { default: TenantLayout } = await import('../layout');
const { t } = await import('@/i18n/is');

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme', name: 'Acme', status: 'active' as const };
const render = async (slug = 'acme') =>
  renderToStaticMarkup(await TenantLayout({ children: <p>content</p>, params: Promise.resolve({ tenant: slug }) }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the tenant layout', () => {
  it('checks the session, then shows an active tenant\'s pages', async () => {
    tenants.currentTenant.mockResolvedValue(TENANT);
    expect(await render()).toContain('<p>content</p>');
    expect(session.currentUser).toHaveBeenCalledOnce();
    expect(tenants.currentTenant).toHaveBeenCalledExactlyOnceWith('acme');
  });

  // Decision 100: „Tölfræði“ is a plain link, for an active tenant whose module has `analytics`.
  it('links to „Tölfræði“ only for an active tenant whose module has analytics', async () => {
    tenants.currentTenant.mockResolvedValue(TENANT);
    expect(await render()).not.toContain('/analytics');
    tenants.currentTenant.mockResolvedValue({ ...TENANT, slug: 'dld', name: 'DLD' });
    expect(await render('dld')).toMatch(/<a href="\/t\/dld\/analytics">.*Tölfræði/);
    tenants.currentTenant.mockResolvedValue({ ...TENANT, slug: 'dld', name: 'DLD', status: 'suspended' });
    expect(await render('dld')).not.toContain('/analytics');
  });

  it('answers 404 for a tenant the editor is not a member of', async () => {
    tenants.currentTenant.mockResolvedValue(null);
    await expect(render('other')).rejects.toThrow('NOT_FOUND');
  });

  it('shows "Vefur óvirkur" instead of the pages of a suspended tenant', async () => {
    tenants.currentTenant.mockResolvedValue({ ...TENANT, status: 'suspended' });
    const html = await render();
    expect(html).toContain(t.tenant.inactive);
    expect(t.tenant.inactive).toBe('Vefur óvirkur');
    expect(html).not.toContain('content');
  });

  // The account entry says who is signed in and leads to the tenant's account page; "Skrá út" is there.
  it('shows the account entry with the signed-in address, leading to the tenant\'s account page', async () => {
    tenants.currentTenant.mockResolvedValue(TENANT);
    const html = await render();
    expect(html).toMatch(/<a [^>]*href="\/t\/acme\/account"[^>]*>.*ritstjori@example\.is/);
    expect(html).not.toContain(t.app.signOut);
    // Without a name the entry keeps „Aðgangur“; the tenant without a brand mark keeps its initial.
    expect(html).toContain(`<span class="acct-name" data-testid="account-name">${t.account.title}</span>`);
    expect(html).toContain('<span class="tile" aria-hidden="true">A</span>');
  });

  it('names the account in the sidebar by its full name, over its address', async () => {
    tenants.currentTenant.mockResolvedValue(TENANT);
    session.currentUser.mockResolvedValueOnce({ id: 'user-id', email: 'ritstjori@example.is', name: 'Dagný Ósk Jónsdóttir' });
    const html = await render();
    expect(html).toContain('<span class="acct-name" data-testid="account-name">Dagný Ósk Jónsdóttir</span><span class="acct-mail">ritstjori@example.is</span>');
  });

  // A suspended tenant's pages are not shown, so its editor reaches the account page outside it.
  it('leads a suspended tenant\'s editor to the account page outside the tenant', async () => {
    tenants.currentTenant.mockResolvedValue({ ...TENANT, status: 'suspended' });
    const html = await render();
    expect(html).toContain('href="/account"');
    expect(html).not.toContain('/t/acme/account');
  });

  it('never resolves the tenant without a session', async () => {
    session.currentUser.mockRejectedValueOnce(new Error('REDIRECT /login'));
    await expect(render()).rejects.toThrow('REDIRECT /login');
    expect(tenants.currentTenant).not.toHaveBeenCalled();
  });
});

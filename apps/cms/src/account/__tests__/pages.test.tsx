import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  usePathname: () => '/account',
}));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => ({})) }));
vi.mock('@/app/login/actions', () => ({ signOut: vi.fn() }));
const account = vi.hoisted(() => ({ loadAccount: vi.fn() }));
vi.mock('@/account/load', () => account);
const tenants = vi.hoisted(() => ({ currentTenant: vi.fn(), listMyTenants: vi.fn() }));
vi.mock('@/lib/tenant', () => ({ ...tenants, isActive: (row: { status: string }) => row.status === 'active' }));
vi.mock('@/modules/registry', () => ({ getModule: () => undefined }));
vi.mock('@/editor/unsaved', () => ({ onSignOut: () => () => undefined, announceSignOut: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: vi.fn() }));

const { default: AccountPage } = await import('@/app/(editor)/account/page');
const { default: TenantAccountPage, generateMetadata } = await import('@/app/(editor)/t/[tenant]/account/page');

const EMAIL = 'ritstjori@example.is';
const ACME = { id: 't1', slug: 'acme', name: 'Acme', status: 'active' as const };
const inTenant = async (slug = 'acme') => renderToStaticMarkup(await TenantAccountPage({ params: Promise.resolve({ tenant: slug }) }));

beforeEach(() => {
  vi.clearAllMocks();
  account.loadAccount.mockResolvedValue({ email: EMAIL, hasAuthenticator: false });
  tenants.currentTenant.mockResolvedValue(ACME);
  tenants.listMyTenants.mockResolvedValue([ACME, { ...ACME, id: 't2', slug: 'bolti', name: 'Bolti' }]);
});

describe('the account page in a tenant', () => {
  it('shows the address, the tenant, the password row and "Skrá út" as settings rows', async () => {
    const html = await inTenant();
    expect(html).toContain(`<span class="kicker">Acme</span><h1>${t.account.title}</h1>`);
    const row = (id: string) => new RegExp(`<section class="srow" aria-labelledby="${id}">.*?</section>`).exec(html)?.[0] ?? '';
    expect(row('acct-email')).toContain(`<h2 id="acct-email">${t.login.emailLabel}</h2><p class="help">${t.account.emailHelp}</p>`);
    expect(row('acct-email')).toContain(`<p class="srow-v" data-testid="account-email">${EMAIL}</p>`);
    expect(row('acct-sites')).toContain(`<h2 id="acct-sites">${t.account.site}</h2>`);
    expect(row('acct-sites')).toMatch(/<a href="\/t\/acme" class="acct-site">.*Acme<\/a>/);
    // The password form opens in place (PasswordRow); closed, the row offers the button.
    expect(row('acct-password')).toContain(t.account.passwordHelp);
    expect(row('acct-password')).toContain(`>${t.account.changePassword}</button>`);
    expect(row('acct-password')).not.toContain('<input');
    expect(row('acct-out')).toContain(t.account.signOutHelp);
    expect(row('acct-out')).toMatch(new RegExp(`<button type="submit" class="btn btn-line">.*${t.app.signOut}</button>`));
    // View only: the address is text, and nothing offers to change it.
    expect(html).not.toMatch(/<input[^>]*type="email"(?![^>]*hidden)/);
  });

  it('answers 404 for a tenant the editor is not a member of, before reading the account', async () => {
    tenants.currentTenant.mockResolvedValue(null);
    await expect(inTenant('other')).rejects.toThrow('NOT_FOUND');
    expect(account.loadAccount).not.toHaveBeenCalled();
  });

  it('renders nothing for a suspended tenant (the layout shows its notice)', async () => {
    tenants.currentTenant.mockResolvedValue({ ...ACME, status: 'suspended' });
    expect(await inTenant()).toBe('');
  });

  it('is named in the browser title as the tenant\'s other pages are', async () => {
    expect(await generateMetadata({ params: Promise.resolve({ tenant: 'acme' }) })).toEqual({ title: `${t.account.title} | Acme Vefstjórn` });
  });
});

describe('the account page outside a tenant', () => {
  it('shows the address and every tenant of the editor, in a sidebar whose account entry is the current page', async () => {
    const html = renderToStaticMarkup(await AccountPage());
    expect(html).toContain(`<h2 id="acct-sites">${t.account.sites}</h2>`);
    expect(html).toMatch(/href="\/t\/acme" class="acct-site">.*Acme<\/a>.*href="\/t\/bolti" class="acct-site">.*Bolti<\/a>/);
    expect(html).not.toContain('class="kicker"');
    expect(html).toMatch(/<a [^>]*href="\/account"[^>]*aria-current="page"/);
    expect(html).toContain(t.app.signOut);
  });

  it('shows no tenant row for someone without one', async () => {
    tenants.listMyTenants.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AccountPage());
    expect(html).not.toContain('acct-sites');
  });
});

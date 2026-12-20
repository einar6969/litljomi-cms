import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  usePathname: () => '/account',
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => ({})) }));
vi.mock('@/app/login/actions', () => ({ signOut: vi.fn() }));
const account = vi.hoisted(() => ({ loadAccount: vi.fn() }));
vi.mock('@/account/load', () => account);
const tenants = vi.hoisted(() => ({ currentTenant: vi.fn(), listMyTenants: vi.fn() }));
vi.mock('@/lib/tenant', () => ({ ...tenants, isActive: (row: { status: string }) => row.status === 'active' }));
const MARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><path d="M0 0h2v1H0z"/></svg>';
vi.mock('@/modules/registry', () => ({ getModule: () => undefined, getMark: (slug: string) => (slug === 'bolti' ? MARK : undefined) }));
const siteUrl = vi.hoisted(() => ({ tenantSiteUrl: vi.fn() }));
vi.mock('@/lib/tenant-site', () => siteUrl);
vi.mock('@/editor/unsaved', () => ({ onSignOut: () => () => undefined, announceSignOut: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: vi.fn() }));

const editors = vi.hoisted(() => ({ listEditorsAsEditor: vi.fn() }));
vi.mock('@/privileged/editors/editors-route', () => editors);
vi.mock('@/app/(editor)/t/[tenant]/editor-actions', () => ({ inviteEditorAction: vi.fn(), cancelInvitationAction: vi.fn() }));

const { default: AccountPage } = await import('@/app/(editor)/account/page');
const { default: TenantAccountPage, generateMetadata } = await import('@/app/(editor)/t/[tenant]/account/page');

const EMAIL = 'ritstjori@example.is';
const ACME = { id: 't1', slug: 'acme', name: 'Acme', status: 'active' as const };
const inTenant = async (slug = 'acme') => renderToStaticMarkup(await TenantAccountPage({ params: Promise.resolve({ tenant: slug }) }));

beforeEach(() => {
  vi.clearAllMocks();
  account.loadAccount.mockResolvedValue({ email: EMAIL, name: null, hasAuthenticator: false });
  tenants.currentTenant.mockResolvedValue(ACME);
  siteUrl.tenantSiteUrl.mockResolvedValue('https://acme.example/');
  editors.listEditorsAsEditor.mockResolvedValue({ ok: true, editors: [{ id: 'e1', email: 'annar@example.is', name: 'Annar Ritstjóri' }], invitations: [] });
  tenants.listMyTenants.mockResolvedValue([ACME, { ...ACME, id: 't2', slug: 'bolti', name: 'Bolti' }]);
});

describe('the account page in a tenant', () => {
  const section = (html: string, label: string) => new RegExp(`<section [^>]*aria-label(?:ledby)?="${label}">.*?</section>`, 's').exec(html)?.[0] ?? '';

  it('shows who is signed in, the password, "Skrá út" and the website, in that order', async () => {
    const html = await inTenant();
    expect(html).toContain(`<span class="top-name">Acme</span></header><main class="page"><div class="head"><div class="head-t"><h1>${t.account.title}</h1>`);
    expect(html).toMatch(new RegExp(`aria-label="${t.account.name}".*aria-labelledby="acct-password".*aria-labelledby="acct-session".*aria-labelledby="acct-site"`, 's'));
    // Without a name the card says so and offers to give one; the address is text, and nothing offers to change it.
    const me = section(html, t.account.name);
    expect(me).toContain(`<h2 class="acct-none" data-testid="account-name-value">${t.account.nameNone}</h2><p data-testid="account-email">${EMAIL}</p>`);
    expect(me).toContain(`<span>${t.account.addName}</span></button>`);
    expect(html).not.toContain('<input');
    // The password form opens in place (PasswordRow), with what a change does; closed, the row offers the button, and no dots.
    const password = section(html, 'acct-password');
    expect(password).not.toContain(t.account.passwordHelp);
    expect(password).toContain(`aria-label="${t.account.changePassword}">${t.account.change}</button>`);
    expect(password).not.toContain('•');
    const session = section(html, 'acct-session');
    expect(session).toContain(`<h2 id="acct-session">${t.account.session}</h2><p class="help">${t.account.sessionHelp}</p>`);
    expect(session).toMatch(new RegExp(`<button type="submit" class="btn btn-line acct-out">.*${t.app.signOut}</button>`));
    // The website: its mark or initial, the way to its start page, and its address.
    const site = section(html, 'acct-site');
    expect(site).toContain('<span class="acct-mark acct-mark-lg" aria-hidden="true">A</span>');
    expect(site).toContain('<h2 id="acct-site"><a href="/t/acme">Acme</a></h2>');
    expect(site).toMatch(/<a href="https:\/\/acme\.example\/" target="_blank" rel="noopener noreferrer"[^>]*data-testid="account-site"><span>acme\.example<\/span>/);
  });

  it('shows the account\'s name and its initials', async () => {
    account.loadAccount.mockResolvedValue({ email: EMAIL, name: 'Dagný Ósk Jónsdóttir', hasAuthenticator: false });
    const me = section(await inTenant(), t.account.name);
    expect(me).toContain('<h2 data-testid="account-name-value">Dagný Ósk Jónsdóttir</h2>');
    expect(me).toContain('aria-hidden="true">DJ</span>');
    expect(me).toContain(`<span>${t.account.changeName}</span></button>`);
  });

  it('keeps a tenant\'s brand mark, and shows no address where the website has none', async () => {
    tenants.currentTenant.mockResolvedValue({ ...ACME, slug: 'bolti', name: 'Bolti' });
    siteUrl.tenantSiteUrl.mockResolvedValue(null);
    const site = section(await inTenant('bolti'), 'acct-site');
    expect(site).toContain(`<span class="acct-mark acct-mark-lg has-mark" aria-hidden="true"><img src="data:image/svg+xml,${encodeURIComponent(MARK)}" alt=""/></span>`);
    expect(site).not.toContain('data-testid="account-site"');
  });

  it('shows who edits the tenant, read for that tenant; a failure there leaves the page', async () => {
    const html = await inTenant();
    expect(editors.listEditorsAsEditor).toHaveBeenCalledExactlyOnceWith('acme');
    expect(siteUrl.tenantSiteUrl).toHaveBeenCalledExactlyOnceWith('t1');
    expect(html).toContain('Annar Ritstjóri');
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    editors.listEditorsAsEditor.mockRejectedValue(new Error('invitation_list: XX000'));
    const failed = await inTenant();
    expect(failed).toContain(t.editors.loadFailed);
    expect(failed).toContain(t.account.changePassword);
    error.mockRestore();
  });

  it('answers 404 for a tenant the editor is not a member of, before reading the account', async () => {
    tenants.currentTenant.mockResolvedValue(null);
    await expect(inTenant('other')).rejects.toThrow('NOT_FOUND');
    expect(editors.listEditorsAsEditor).not.toHaveBeenCalled();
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
    // Who edits a tenant is shown inside it alone.
    expect(html).not.toContain('acct-editors');
    expect(html).not.toContain(t.editors.invite);
    expect(html).toContain(`<h2 id="acct-sites" class="acct-sites-h">${t.tenants.title}</h2>`);
    expect(html).toMatch(/href="\/t\/acme" class="acct-site">.*Acme<.*href="\/t\/bolti" class="acct-site">.*Bolti</);
    expect(html).not.toContain('class="kicker"');
    expect(html).toMatch(/<button [^>]*data-testid="account-entry" aria-current="page"/);
    expect(html).toContain(t.app.signOut);
    // A tenant with a brand mark shows it in place of its initial, as an image of the SVG.
    expect(html).toContain(`<span class="acct-mark has-mark" aria-hidden="true"><img src="data:image/svg+xml,${encodeURIComponent(MARK)}" alt=""/></span>`);
    // Without a name, the sidebar's entry keeps „Aðgangur“ over the address.
    expect(html).toContain(`<span class="acct-name" data-testid="account-name">${t.account.title}</span><span class="acct-mail">${EMAIL}</span>`);
  });

  it('names the account in the sidebar when it has a name', async () => {
    account.loadAccount.mockResolvedValue({ email: EMAIL, name: 'Einar Zoega', hasAuthenticator: false });
    const html = renderToStaticMarkup(await AccountPage());
    expect(html).toContain(`<span class="acct-name" data-testid="account-name">Einar Zoega</span><span class="acct-mail">${EMAIL}</span>`);
  });

  it('names an only site „Vefur“, and shows no card for someone without one', async () => {
    tenants.listMyTenants.mockResolvedValue([ACME]);
    expect(renderToStaticMarkup(await AccountPage())).toContain(`class="acct-sites-h">${t.account.site}</h2>`);
    tenants.listMyTenants.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AccountPage());
    expect(html).not.toContain('acct-sites');
  });
});

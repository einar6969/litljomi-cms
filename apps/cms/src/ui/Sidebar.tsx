'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { initialsOf } from '@/editor/initials';
import type { NavSection, NewEntryType } from '@/editor/structure';
import { onSignOut } from '@/editor/unsaved';
import { t } from '@/i18n/is';
import { HelpDialog } from './HelpDialog';
import { Icon, type IconName } from './Icon';
import { LinkPending } from './LinkPending';
import { Menu, MenuItem } from './Menu';
import { isSearchKey } from './search-key';
import { useShell } from './Shell';
import { SignOutForm } from './SignOutForm';
import { Wordmark } from './Wordmark';
import type { SearchPlace } from './SearchPalette';

// The palette's code loads when it first opens, never with the page.
const SearchPalette = lazy(() => import('./SearchPalette'));

type Props = {
  /**
   * `documents`: the module takes PDFs (`supportsDocuments`), so the library is „Myndir og skjöl“.
   * `analytics`: the module has `analytics`, so the tenant has „Tölfræði“ (decision 100).
   */
  tenant?: { slug: string; name: string; documents?: boolean; analytics?: boolean };
  /** The tenant's website, as a link under its name: streamed in by the layout, so the page never waits for it. */
  siteLink?: ReactNode;
  sections?: NavSection[];
  /** The types the search offers to make an entry of. */
  creates?: NewEntryType[];
  /**
   * The signed-in account: its name and address, shown in the account entry, and where that entry
   * leads. Without a name the entry says „Aðgangur“ over the address, beside a person's icon.
   */
  account: { email: string; name?: string | null; href: string };
  /** „Skrá út“ in the account menu (a server action, imported by the page that renders the sidebar). */
  signOut: () => Promise<void>;
};

/** What an item without an icon of its own shows: a workspace of several pages, or a single page. */
const defaultIcon = (item: { types?: string[] }): IconName => (item.types ? 'grid' : 'file');

/** A sidebar link, with `aria-current` on its page. */
function NavLink({ href, here, children }: { href: string; here: boolean; children: ReactNode }) {
  return (
    <Link href={href} aria-current={here ? 'page' : undefined}>
      {children}
      <LinkPending />
    </Link>
  );
}

/**
 * The sidebar (decision 105): the tenant's name in type, with its website under it; „Yfirlit“, the
 * content types, the media library and trash; the Litljómi wordmark, „Hjálp“, and the account entry,
 * which says who is signed in and opens a menu with the account page and „Skrá út“.
 */
export function Sidebar({ tenant, siteLink, sections = [], creates = [], account, signOut }: Props) {
  const pathname = usePathname();
  // While an editor page is open the tab listens for a sign-out in another tab; the tab's copies of
  // unsaved changes are removed then (unsaved.ts), whether or not a form is open.
  useEffect(() => onSignOut(() => undefined), []);
  const { close } = useShell();
  const router = useRouter();
  const signOutForm = useRef<HTMLDivElement>(null);
  // The account menu opens beside the sidebar where it stands beside the work, above the entry in the drawer.
  const [menuSide, setMenuSide] = useState<'top' | 'right'>('top');
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1024px)');
    const sync = () => setMenuSide(wide.matches ? 'right' : 'top');
    sync();
    wide.addEventListener('change', sync);
    return () => wide.removeEventListener('change', sync);
  }, []);
  const base = tenant ? `/t/${encodeURIComponent(tenant.slug)}` : '';
  const [searching, setSearching] = useState(false);
  const [shortcut, setShortcut] = useState('⌘K');
  useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('Ctrl K');
  }, []);
  const searchButton = useRef<HTMLButtonElement>(null);
  // Cmd/Ctrl+K opens universal search anywhere in a tenant's pages, a form's field included. One
  // place takes the key first: a text with words selected, or the caret in a link, where it opens
  // „Tengill“ (editor/form/rich-text-links.ts) and marks the event as handled, which is left alone here.
  const hasTenant = Boolean(tenant);
  useEffect(() => {
    if (!hasTenant) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isSearchKey(event)) return;
      event.preventDefault();
      close();
      setSearching(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hasTenant, close]);
  const places: SearchPlace[] = tenant
    ? [
        ...sections.flatMap((section) => section.items.map((item) => ({ label: item.label, href: `${base}/${encodeURIComponent(item.type)}`, icon: item.icon ?? 'file' }) as const)),
        { label: tenant.documents ? t.library.titleDocuments : t.library.title, href: `${base}/assets`, icon: 'images' },
        { label: t.trash.title, href: `${base}/trash`, icon: 'trash' },
        ...(tenant.analytics ? [{ label: t.analytics.title, href: `${base}/analytics`, icon: 'chart' } as const] : []),
      ]
    : [];
  return (
    <aside className="side">
      <button type="button" className="icbtn side-close" aria-label={t.app.closeMenu} onClick={close}>
        <Icon name="close" size={20} />
      </button>
      {tenant ? (
        <>
          <div className="side-id" data-testid="header-tenant">
            <span className="side-name">{tenant.name}</span>
            <div className="side-site">{siteLink}</div>
          </div>
          <button
            ref={searchButton}
            type="button"
            className="side-search"
            aria-haspopup="dialog"
            aria-keyshortcuts="Meta+K Control+K"
            onClick={() => {
              close();
              setSearching(true);
            }}
            data-testid="search-open"
          >
            <Icon name="search" />
            <span>{t.search.open}</span>
            <kbd aria-hidden="true">{shortcut}</kbd>
          </button>
          {searching ? (
            <Suspense fallback={null}>
              <SearchPalette tenantSlug={tenant.slug} places={places} creates={creates} onClosed={() => setSearching(false)} returnFocus={searchButton} />
            </Suspense>
          ) : null}
          <nav aria-label={t.tenant.navigation} className="side-nav">
            <ul className="nav">
              <li>
                <NavLink href={base} here={pathname === base}>
                  <Icon name="home" />
                  {t.tenant.home}
                </NavLink>
              </li>
            </ul>
            {sections.map((section) => (
              <div key={section.heading + section.items[0]?.type}>
                <p className="navh">{section.heading}</p>
                <ul className="nav">
                  {section.items.map((item) => {
                    const pathOf = (type: string) => `${base}/${encodeURIComponent(type)}`;
                    const href = pathOf(item.type);
                    const here = (item.types ?? [item.type]).map(pathOf).some((path) => pathname === path || pathname.startsWith(`${path}/`));
                    return (
                      <li key={item.type}>
                        <NavLink href={href} here={here}>
                          <Icon name={item.icon ?? defaultIcon(item)} />
                          {item.label}
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {/* The media library: a fixed link under the content types (docs-1.0:docs/plans/media-library.md section 6.1). */}
            <ul className="nav nav-fixed">
              <li>
                <NavLink href={`${base}/assets`} here={pathname === `${base}/assets` || pathname.startsWith(`${base}/assets/`)}>
                  <Icon name="images" />
                  {tenant.documents ? t.library.titleDocuments : t.library.title}
                </NavLink>
              </li>
              {/* H2: the trash, beside the library (docs-1.0:docs/plans/2026-12-03-trash.md section 7). */}
              <li>
                <NavLink href={`${base}/trash`} here={pathname === `${base}/trash`}>
                  <Icon name="trash" />
                  {t.trash.title}
                </NavLink>
              </li>
              {/* Decision 100: the site's figures, a plain link; nothing is read for it here. */}
              {tenant.analytics ? (
                <li>
                  <NavLink href={`${base}/analytics`} here={pathname === `${base}/analytics`}>
                    <Icon name="chart" />
                    {t.analytics.title}
                  </NavLink>
                </li>
              ) : null}
            </ul>
          </nav>
        </>
      ) : null}
      <Link href="/" className="side-brand">
        <Wordmark />
      </Link>
      <div className="side-foot">
        <ul className="nav">
          <li>
            <HelpDialog />
          </li>
          <li>
            <Menu
              label={t.account.title}
              side={menuSide}
              align="end"
              sideOffset={8}
              triggerClassName="acct"
              triggerProps={{ 'data-testid': 'account-entry', 'aria-current': pathname === account.href ? 'page' : undefined }}
              trigger={
                <>
                  <span className="acct-av" aria-hidden="true">
                    {initialsOf(account.name ?? null) || <Icon name="user" />}
                  </span>
                  <span className="acct-t">
                    <span className="acct-name" data-testid="account-name">
                      {account.name ?? t.account.title}
                    </span>
                    <span className="acct-mail">{account.email}</span>
                  </span>
                  <Icon name="chevronRight" />
                </>
              }
            >
              <MenuItem icon="user" onSelect={() => router.push(account.href)}>
                {t.account.title}
              </MenuItem>
              <MenuItem icon="signOut" onSelect={() => signOutForm.current?.querySelector('form')?.requestSubmit()}>
                {t.app.signOut}
              </MenuItem>
            </Menu>
            {/* „Skrá út“ is this form, so the sign-out runs as it always has (ui/SignOutForm). */}
            <div ref={signOutForm} hidden>
              <SignOutForm signOut={signOut} />
            </div>
          </li>
        </ul>
      </div>
    </aside>
  );
}

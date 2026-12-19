'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { initialsOf } from '@/editor/initials';
import type { NavSection, NewEntryType } from '@/editor/structure';
import { onSignOut } from '@/editor/unsaved';
import { t } from '@/i18n/is';
import { HelpDialog } from './HelpDialog';
import { Icon } from './Icon';
import { useShell } from './Shell';
import { Wordmark } from './Wordmark';
import { LinkPending } from './LinkPending';
import { TenantMark } from './TenantMark';
import type { SearchPlace } from './SearchPalette';

// The palette's code loads when it first opens, never with the page.
const SearchPalette = lazy(() => import('./SearchPalette'));

type Props = {
  /**
   * `documents`: the module takes PDFs (`supportsDocuments`), so the library is „Myndir og skjöl“.
   * `mark`: the module's brand mark (`branding.mark`), shown in place of the initial.
   * `analytics`: the module has `analytics`, so the tenant has „Tölfræði“ (decision 100).
   */
  tenant?: { slug: string; name: string; documents?: boolean; mark?: string; analytics?: boolean };
  sections?: NavSection[];
  /** The types the search offers to make an entry of. */
  creates?: NewEntryType[];
  /**
   * The signed-in account: its name and address, shown in the account entry, and where that entry
   * leads. Without a name the entry says „Aðgangur“ over the address, beside a person's icon.
   */
  account: { email: string; name?: string | null; href: string };
};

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
 * The sidebar: the wordmark, the tenant (its brand mark or initial, and its name), its content types,
 * media library and trash, help, and the account entry, which says who is signed in (their initials,
 * name and address) and opens the account page ("Skrá út" is there).
 */
export function Sidebar({ tenant, sections = [], creates = [], account }: Props) {
  const pathname = usePathname();
  // While an editor page is open the tab listens for a sign-out in another tab; the tab's copies of
  // unsaved changes are removed then (unsaved.ts), whether or not a form is open.
  useEffect(() => onSignOut(() => undefined), []);
  const { close } = useShell();
  const base = tenant ? `/t/${encodeURIComponent(tenant.slug)}` : '';
  const [searching, setSearching] = useState(false);
  const [shortcut, setShortcut] = useState('⌘K');
  useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('Ctrl K');
  }, []);
  const searchButton = useRef<HTMLButtonElement>(null);
  // Cmd/Ctrl+K opens universal search anywhere in a tenant's pages, a form's field included.
  const hasTenant = Boolean(tenant);
  useEffect(() => {
    if (!hasTenant) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        close();
        setSearching(true);
      }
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
      <Link href="/" className="wm">
        <Wordmark />
      </Link>
      {tenant ? (
        <>
          <Link href={base} className="ten" data-testid="header-tenant">
            <TenantMark name={tenant.name} mark={tenant.mark} className="tile" />
            <span>{tenant.name}</span>
          </Link>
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
          <nav aria-label={t.tenant.navigation}>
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
      <div className="side-foot">
        <ul className="nav">
          <li>
            <HelpDialog />
          </li>
          <li>
            <Link href={account.href} className="acct" aria-current={pathname === account.href ? 'page' : undefined} data-testid="account-entry">
              <span className="acct-av" aria-hidden="true">
                {initialsOf(account.name ?? null) || <Icon name="user" />}
              </span>
              <span className="acct-t">
                <span className="acct-name" data-testid="account-name">
                  {account.name ?? t.account.title}
                </span>
                <span className="acct-mail">{account.email}</span>
              </span>
              <LinkPending />
            </Link>
          </li>
        </ul>
      </div>
    </aside>
  );
}

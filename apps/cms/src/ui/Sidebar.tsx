'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { NavSection } from '@/editor/structure';
import { onSignOut } from '@/editor/unsaved';
import { t } from '@/i18n/is';
import { HelpDialog } from './HelpDialog';
import { Icon } from './Icon';
import { useShell } from './Shell';
import { Wordmark } from './Wordmark';
import { LinkPending } from './LinkPending';

type Props = {
  /** `documents`: the module takes PDFs (`supportsDocuments`), so the library is „Myndir og skjöl“. */
  tenant?: { slug: string; name: string; documents?: boolean };
  sections?: NavSection[];
  /** The signed-in account: its address, shown in the account entry, and where that entry leads. */
  account: { email: string; href: string };
};

/**
 * The glider (docs/editor-craft.md section 3): one indicator behind the current item, with
 * today's active surface. It is placed under the `aria-current` link without motion on the first
 * render and when the layout changes, and travels on the glide spring (globals.css,
 * `[data-glide='move']`). It answers the click: when a link starts a navigation (Link's
 * `onNavigate`, only for a client-side navigation, never a new tab) it travels to that link at once,
 * and the page follows when it has loaded (Einar, 2026-11-16). The link it is on carries
 * `data-glide-at`. Until the new page is there it is the clicked link (`intent`); when the path
 * changes, or the browser goes back or forward, it is the `aria-current` link again, so a navigation
 * that ends elsewhere takes the glider with it. Before it is placed, and without JavaScript, the link
 * keeps its own look.
 */
function useGlider(nav: RefObject<HTMLElement | null>, glider: RefObject<HTMLElement | null>, pathname: string) {
  const at = useRef<{ link: Element; top: number; height: number } | null>(null);
  const intent = useRef<HTMLElement | null>(null);
  const place = useRef((mode: 'still' | 'move') => {
    const box = nav.current;
    const mark = glider.current;
    if (!box || !mark) return;
    const wanted = intent.current?.isConnected ? intent.current : null;
    const link = wanted ?? box.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!link) {
      at.current?.link.removeAttribute('data-glide-at');
      at.current = null;
      delete box.dataset.glide;
      return;
    }
    const top = link.offsetTop;
    const height = link.offsetHeight;
    const was = at.current;
    if (was && was.link === link && was.top === top && was.height === height) return;
    if (was?.link !== link) {
      was?.link.removeAttribute('data-glide-at');
      link.setAttribute('data-glide-at', '');
    }
    at.current = { link, top, height };
    box.dataset.glide = mode === 'move' && was !== null && was.link !== link ? 'move' : 'still';
    mark.style.transform = `translateY(${top}px)`;
    mark.style.height = `${height}px`;
  });
  useLayoutEffect(() => {
    intent.current = null;
    place.current('move');
  }, [pathname]);
  useEffect(() => {
    const box = nav.current;
    // Labels that wrap, fonts that arrive, the drawer's own width: placed again, without motion.
    const observer = box && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => place.current('still')) : null;
    if (box) observer?.observe(box);
    // Back or forward while a click's page loads: the browser's navigation wins.
    const settle = () => {
      intent.current = null;
      place.current('move');
    };
    window.addEventListener('popstate', settle);
    return () => {
      observer?.disconnect();
      window.removeEventListener('popstate', settle);
    };
  }, [nav]);
  return (href: string) => {
    const link = [...(nav.current?.querySelectorAll<HTMLElement>('a[href]') ?? [])].find((a) => a.getAttribute('href') === href);
    if (!link) return;
    intent.current = link;
    place.current('move');
  };
}

/** A sidebar link: `aria-current` on its page, the glider sent to it when it starts a navigation. */
function NavLink({ href, here, go, children }: { href: string; here: boolean; go: (href: string) => void; children: ReactNode }) {
  return (
    <Link href={href} aria-current={here ? 'page' : undefined} onNavigate={() => go(href)}>
      {children}
      <LinkPending />
    </Link>
  );
}

/**
 * The sidebar: the wordmark, the tenant, its content types, media library and trash, help, and the account
 * entry, which says who is signed in and opens the account page ("Skrá út" is there).
 */
export function Sidebar({ tenant, sections = [], account }: Props) {
  const pathname = usePathname();
  // While an editor page is open the tab listens for a sign-out in another tab; the tab's copies of
  // unsaved changes are removed then (unsaved.ts), whether or not a form is open.
  useEffect(() => onSignOut(() => undefined), []);
  const { close } = useShell();
  const navRef = useRef<HTMLElement>(null);
  const gliderRef = useRef<HTMLSpanElement>(null);
  const glideTo = useGlider(navRef, gliderRef, pathname);
  const base = tenant ? `/t/${encodeURIComponent(tenant.slug)}` : '';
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
            <span className="tile" aria-hidden="true">
              {tenant.name.charAt(0).toUpperCase()}
            </span>
            <span>{tenant.name}</span>
          </Link>
          <nav ref={navRef} aria-label={t.tenant.navigation}>
            <span ref={gliderRef} className="glider" aria-hidden="true" />
            {sections.map((section) => (
              <div key={section.heading + section.items[0]?.type}>
                <p className="navh">{section.heading}</p>
                <ul className="nav">
                  {section.items.map((item) => {
                    const href = `${base}/${encodeURIComponent(item.type)}`;
                    const here = pathname === href || pathname.startsWith(`${href}/`);
                    return (
                      <li key={item.type}>
                        <NavLink href={href} here={here} go={glideTo}>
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
                <NavLink href={`${base}/assets`} here={pathname === `${base}/assets` || pathname.startsWith(`${base}/assets/`)} go={glideTo}>
                  <Icon name="image" />
                  {tenant.documents ? t.library.titleDocuments : t.library.title}
                </NavLink>
              </li>
              {/* H2: the trash, beside the library (docs-1.0:docs/plans/2026-12-03-trash.md section 7). */}
              <li>
                <NavLink href={`${base}/trash`} here={pathname === `${base}/trash`} go={glideTo}>
                  <Icon name="trash" />
                  {t.trash.title}
                </NavLink>
              </li>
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
              <Icon name="user" />
              <span className="acct-t">
                {t.account.title}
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

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { NavSection } from '@/editor/structure';
import { t } from '@/i18n/is';
import { HelpDialog } from './HelpDialog';
import { Icon } from './Icon';
import { useShell } from './Shell';
import { SignOutForm } from './SignOutForm';
import { Wordmark } from './Wordmark';
import { LinkPending } from './LinkPending';

type Props = {
  tenant?: { slug: string; name: string };
  sections?: NavSection[];
  signOut: () => Promise<void>;
};

/**
 * The glider (docs/design/editor-craft.md section 3): one indicator behind the current item, with
 * today's active surface. It is placed under the `aria-current` link without motion on the first
 * render and when the layout changes, and travels to the new item on navigation (globals.css,
 * `[data-glide='move']`). Before it is placed, and without JavaScript, the link keeps its own look.
 */
function useGlider(nav: RefObject<HTMLElement | null>, glider: RefObject<HTMLElement | null>, pathname: string) {
  const at = useRef<{ link: Element; top: number; height: number } | null>(null);
  const place = useRef((mode: 'still' | 'move') => {
    const box = nav.current;
    const mark = glider.current;
    if (!box || !mark) return;
    const link = box.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!link) {
      at.current = null;
      delete box.dataset.glide;
      return;
    }
    const top = link.offsetTop;
    const height = link.offsetHeight;
    const was = at.current;
    if (was && was.link === link && was.top === top && was.height === height) return;
    at.current = { link, top, height };
    box.dataset.glide = mode === 'move' && was !== null && was.link !== link ? 'move' : 'still';
    mark.style.transform = `translateY(${top}px)`;
    mark.style.height = `${height}px`;
  });
  useLayoutEffect(() => place.current('move'), [pathname]);
  // Labels that wrap, fonts that arrive, the drawer's own width: placed again, without motion.
  useEffect(() => {
    const box = nav.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => place.current('still'));
    observer.observe(box);
    return () => observer.disconnect();
  }, [nav]);
}

/** The sidebar: the wordmark, the tenant, its content types and media library, help and "Skrá út". */
export function Sidebar({ tenant, sections = [], signOut }: Props) {
  const pathname = usePathname();
  const { close } = useShell();
  const navRef = useRef<HTMLElement>(null);
  const gliderRef = useRef<HTMLSpanElement>(null);
  useGlider(navRef, gliderRef, pathname);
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
                        <Link href={href} aria-current={here ? 'page' : undefined}>
                          {item.label}
                          <LinkPending />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {/* The media library: a fixed link under the content types (docs/plans/media-library.md section 6.1). */}
            <ul className="nav nav-fixed">
              <li>
                <Link href={`${base}/assets`} aria-current={pathname === `${base}/assets` || pathname.startsWith(`${base}/assets/`) ? 'page' : undefined}>
                  <Icon name="image" />
                  {t.library.title}
                  <LinkPending />
                </Link>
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
            <SignOutForm signOut={signOut} />
          </li>
        </ul>
      </div>
    </aside>
  );
}

'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';

/**
 * One tab: its words, its count (null when it could not be counted), whether it is in force, and
 * its address, or, where the state is not in the URL (the picker), what choosing it does. A tab
 * with an address may also take a plain click itself (`onNavigate`, instead of the navigation; a
 * new tab or window still opens the address) and hear that it may be chosen next (`onIntent`, on
 * pointer and focus). `pending`: chosen, and on its way, while the tab in force stays.
 */
export type StatusTab = { label: string; count?: number | null; current: boolean } & (
  { href: string; onNavigate?: () => void; onIntent?: () => void; pending?: boolean } | { key: string; onSelect: () => void }
);

type Props = {
  /** The tabs' name for a screen reader. */
  label: string;
  tabs: readonly StatusTab[];
  /** One control of joined parts, for a few choices that exclude each other (a period), not filters. */
  joined?: boolean;
};

/**
 * Counted tabs (the entry list's statuses, the library's and the picker's filters): one link per
 * tab, so a click, Enter or a new tab applies it, with or without JavaScript; in the picker, a button. The tab in force is `aria-current`.
 * On a narrow screen the row scrolls sideways rather than wrap, and starts scrolled so that the
 * tab in force is in view.
 */
export function StatusTabs({ label, tabs, joined = false }: Props) {
  const nav = useRef<HTMLElement>(null);
  const here = tabs.find((tab) => tab.current);
  const current = here ? ('href' in here ? here.href : here.key) : '';
  useEffect(() => {
    const box = nav.current;
    const tab = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !tab) return;
    const right = tab.offsetLeft + tab.offsetWidth;
    if (tab.offsetLeft < box.scrollLeft || right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth;
  }, [current]);
  return (
    <nav ref={nav} aria-label={label} className={joined ? 'tabs tabs-joined' : 'tabs'}>
      <ul>
        {tabs.map((tab) => {
          const inner = (
            <>
              {tab.label}
              {/* The space makes the tab's name "Birt 7", not "Birt7". */}
              {typeof tab.count === 'number' ? (
                <>
                  {' '}
                  <span className="tab-n">{tab.count}</span>
                </>
              ) : null}
            </>
          );
          return 'href' in tab ? (
            <li key={tab.href}>
              <Link
                href={tab.href}
                prefetch={false}
                className="tab"
                aria-current={tab.current ? 'true' : undefined}
                data-pending={tab.pending ? '' : undefined}
                onNavigate={
                  tab.onNavigate
                    ? (event) => {
                        event.preventDefault();
                        tab.onNavigate?.();
                      }
                    : undefined
                }
                onPointerEnter={tab.onIntent}
                onFocus={tab.onIntent}
              >
                {inner}
              </Link>
            </li>
          ) : (
            <li key={tab.key}>
              <button type="button" className="tab" aria-current={tab.current ? 'true' : undefined} onClick={tab.onSelect}>
                {inner}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

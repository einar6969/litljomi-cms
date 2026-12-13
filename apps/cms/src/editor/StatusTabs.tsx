'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';

type Props = {
  /** The tabs' name for a screen reader. */
  label: string;
  /** The list's own address. */
  base: string;
  /** The title search in force, kept when another status is chosen. */
  q: string;
  /** The status in force; '' is every status. */
  current: string;
  /** Each status, with its count under the search in force (null when it could not be counted). */
  options: { value: string; label: string; count?: number | null }[];
};

/** A tab's address: the list with the search kept and the status chosen. */
export function statusTabHref(base: string, q: string, status: string): string {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status) params.set('status', status);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

/**
 * The list's status filter: one link per status, so a click, Enter or a new tab applies it, with or
 * without JavaScript. The status in force is `aria-current`. On a narrow screen the row scrolls
 * sideways rather than wrap, and starts scrolled so that the status in force is in view.
 */
export function StatusTabs({ label, base, q, current, options }: Props) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = nav.current;
    const here = box?.querySelector<HTMLElement>('a[aria-current]');
    if (!box || !here) return;
    const right = here.offsetLeft + here.offsetWidth;
    if (here.offsetLeft < box.scrollLeft || right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth;
  }, [current]);
  return (
    <nav ref={nav} aria-label={label} className="tabs">
      <ul>
        {options.map((option) => (
          <li key={option.value}>
            <Link href={statusTabHref(base, q, option.value)} prefetch={false} className="tab" aria-current={option.value === current ? 'true' : undefined}>
              {option.label}
              {/* The space makes the tab's name "Birt 7", not "Birt7". */}
              {typeof option.count === 'number' ? (
                <>
                  {' '}
                  <span className="tab-n">{option.count}</span>
                </>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

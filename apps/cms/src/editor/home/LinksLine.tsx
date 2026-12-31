'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { focusBeside } from '../ConfirmType';
import { linksCookie } from './links-line';

/**
 * The broken links' line of „Bíður þín“ (ST-03), which can be put away until the next weekly check: whoever knows of
 * the link and keeps it isn't told every day. „Tenglar“ lists it all the while.
 */
export function LinksLine({ tenantSlug, newest, children }: { tenantSlug: string; newest: string | null; children: ReactNode }) {
  const [gone, setGone] = useState(false);
  const line = useRef<HTMLLIElement>(null);
  if (gone) return null;
  const base = `/t/${encodeURIComponent(tenantSlug)}`;
  const id = 'home-links';
  const putAway = () => {
    if (newest !== null) document.cookie = linksCookie(base, newest, window.location.protocol === 'https:');
    // Before the line goes, while its neighbours can still be found from it.
    if (line.current) focusBeside(line.current);
    setGone(true);
  };
  return (
    <li ref={line} className="home-line">
      <span className="home-line-i">
        <Icon name="link" />
      </span>
      <span className="home-line-t" id={id}>
        {children}
      </span>
      <span className="home-acts">
        <Link href={`${base}/links`} className="btn btn-line btn-sm" prefetch={false} aria-describedby={id}>
          {t.people.review.look}
        </Link>
        <Button variant="quiet" size="sm" aria-describedby={id} onClick={putAway}>
          {t.links.putAway}
        </Button>
      </span>
    </li>
  );
}

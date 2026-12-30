'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { initialsOf } from '@/editor/initials';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { Avatar } from './Avatar';

/** Closed, on this device only: the browser keeps it, nothing is sent. */
const keyOf = (tenantSlug: string) => `vefstjorn:alone:${tenantSlug}`;

/**
 * „Ritstjórar“ for the one editor of a site, with the word that nobody else has access and the way to invite
 * someone. Closing it takes the card away, as the start page was without it. It is drawn only in the browser,
 * once it is known not to have been closed.
 */
export function AloneEditors({ tenantSlug, name }: { tenantSlug: string; name: string | null }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem(keyOf(tenantSlug)) === null);
    } catch {
      setOpen(true);
    }
  }, [tenantSlug]);
  if (!open) return null;
  const close = () => {
    try {
      window.localStorage.setItem(keyOf(tenantSlug), '1');
    } catch {
      // No storage: it stays closed for as long as the page does.
    }
    document.querySelector<HTMLElement>('.home-greet')?.focus();
    setOpen(false);
  };
  const account = `/t/${encodeURIComponent(tenantSlug)}/account`;
  return (
    <section className="home-card home-editors" aria-labelledby="home-editors-h">
      <div className="home-card-h">
        <h2 id="home-editors-h">{t.home.editors}</h2>
        <Link href={account} className="home-more" prefetch={false}>
          {t.home.account} →
        </Link>
      </div>
      <ul className="home-people">
        <li className="home-person">
          <Avatar who={{ initials: initialsOf(name), tone: 'you' }} />
          <span>
            {/* Without a name, „Þú“ says who: „Annar ritstjóri“ would be someone else. */}
            {name ?? t.home.you}
            {name ? <span className="home-muted"> {t.home.youSuffix}</span> : null}
          </span>
        </li>
      </ul>
      <div className="home-alone">
        <p>{t.people.alone.text}</p>
        <div className="home-alone-acts">
          <Link href={account} className="btn btn-line btn-sm" prefetch={false}>
            {t.people.alone.invite}
          </Link>
          <button type="button" className="icbtn" aria-label={t.people.alone.close} title={t.people.alone.close} onClick={close}>
            <Icon name="close" />
          </button>
        </div>
      </div>
    </section>
  );
}

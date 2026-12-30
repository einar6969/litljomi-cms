import Link from 'next/link';
import type { ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Icon, type IconName } from '@/ui/Icon';

/**
 * A line of „Bíður þín“ that is no entry row, with one action: an icon where a row has its picture. Below
 * 768 px the whole line is the action, with an arrow (app/styles). `reload`: the action reads the page again, so
 * it is a plain link that loads it.
 */
export function WaitingLine({ id, icon, href, action, reload = false, children }: { id: string; icon: IconName; href: string; action: string; reload?: boolean; children: ReactNode }) {
  const link = { href, className: 'btn btn-line btn-sm home-go', 'aria-describedby': id };
  const label = <span className="home-go-t">{action}</span>;
  return (
    <li className="home-line home-line-one">
      <span className="home-line-i">
        <Icon name={icon} />
      </span>
      <span className="home-line-t" id={id}>
        {children}
      </span>
      <span className="home-acts">
        {reload ? (
          <a {...link}>{label}</a>
        ) : (
          <Link {...link} prefetch={false}>
            {label}
          </Link>
        )}
      </span>
    </li>
  );
}

/** A source that could not be read: never shown as „nothing waits“. */
export function UnreadLine({ id, message, href }: { id: string; message: string; href: string }) {
  return (
    <WaitingLine id={id} icon="warning" href={href} action={t.people.retry} reload>
      <span className="home-line-title">{message}</span>
    </WaitingLine>
  );
}

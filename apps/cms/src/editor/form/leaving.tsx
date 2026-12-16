'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useState, useTransition, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';

/**
 * What a link to another form of the same workspace asks of this one before it is followed: to save
 * what waits (`settle`), unless the form already says that it can't (`stuck`).
 */
export type Leaving = { settle: () => Promise<boolean>; stuck: boolean };

const LeavingContext = createContext<Leaving>({ settle: () => Promise.resolve(true), stuck: false });
export const LeavingProvider = LeavingContext.Provider;

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string; children: ReactNode };

/**
 * A link from one form to another that is worked on beside it. The editor goes back and forth, so the
 * next form must not open on a draft this one is still saving: it would show the older content, and its
 * first save would meet a conflict. So the link saves first and then goes. When that save fails the
 * editor stays, with the form's notice; a second click goes all the same, as any other link does, and
 * the tab keeps the copy of the changes (§5.5). A new tab or window opens at once.
 */
export function FormLink({ href, children, onClick, ...props }: Props) {
  const router = useRouter();
  const { settle, stuck } = useContext(LeavingContext);
  const [saving, setSaving] = useState(false);
  const [going, startGoing] = useTransition();
  const follow = async (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (saving || going) return;
    if (!stuck) {
      setSaving(true);
      const saved = await settle().catch(() => false);
      setSaving(false);
      if (!saved) return;
    }
    startGoing(() => router.push(href));
  };
  return (
    <Link href={href} prefetch={false} {...props} aria-busy={saving || going || undefined} onClick={(e) => void follow(e)}>
      {children}
      {saving || going ? <span aria-hidden="true" className="spin link-pending" /> : null}
    </Link>
  );
}

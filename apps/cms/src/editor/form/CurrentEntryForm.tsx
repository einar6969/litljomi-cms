'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type ComponentProps } from 'react';
import { t } from '@/i18n/is';
import { lastSeenVersion } from '../seen-versions';
import { EntryForm } from './EntryForm';

/**
 * The entry's form, opened only on a draft that is not older than one this browser tab has saved or
 * read. The browser's Back and Forward bring a page back as it was when it was left, from Next.js's own
 * cache: its form would show the older content, and its first save would be refused as if somebody else
 * had changed the entry. Such a page is read again first. Once open, the form stays: its own saves
 * move the version on, and nothing here replaces what is on the screen.
 */
export function CurrentEntryForm(props: ComponentProps<typeof EntryForm>) {
  const { entryId, initialVersion } = props;
  const router = useRouter();
  const [open, setOpen] = useState(() => initialVersion >= lastSeenVersion(entryId));
  const current = open || initialVersion >= lastSeenVersion(entryId);
  useEffect(() => {
    if (open) return;
    if (current) setOpen(true);
    else router.refresh();
  }, [open, current, router]);
  if (current) return <EntryForm {...props} />;
  return (
    <div className="card empty m-12">
      <span className="spin" />
      <p role="status" className="text-muted">
        {t.singleton.opening}
      </p>
    </div>
  );
}

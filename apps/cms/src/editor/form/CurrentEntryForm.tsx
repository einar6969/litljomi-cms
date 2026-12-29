'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useState, type ComponentProps } from 'react';
import { lastSeenVersion, recallSavedVersion, saveOnItsWay } from '../seen-versions';
import { EntryForm } from './EntryForm';
import { OpeningForm } from './OpeningForm';

/**
 * The entry's form, opened only on a draft that is not older than one this browser tab has saved or
 * read. The browser's Back and Forward bring a page back as it was when it was left, from Next.js's own
 * cache: its form would show the older content, and its first save would be refused as if somebody else
 * had changed the entry. Such a page is read again first, and once more if a save this tab was sending
 * landed after that reading; while one is on its way, nothing is opened. Once open, the form stays: its own saves
 * move the version on, and nothing here replaces what is on the screen.
 *
 * A reload brings a page from the server, but it may have been read just before the last save of the page it
 * replaces landed. What that page heard is kept in the tab (`recallSavedVersion`). The server doesn't know it, so
 * it is looked at once the page is there, before anything can be typed in it.
 */
export function CurrentEntryForm(props: ComponentProps<typeof EntryForm> & { entryId: string }) {
  const { entryId, initialVersion } = props;
  const router = useRouter();
  const isCurrent = () => saveOnItsWay(entryId) === undefined && initialVersion >= lastSeenVersion(entryId);
  const [open, setOpen] = useState(isCurrent);
  const current = open || isCurrent();
  const [answered, setAnswered] = useState(0);
  useLayoutEffect(() => {
    if (initialVersion < recallSavedVersion(entryId)) setOpen(false);
    // Only as the page opens: from then on the form's own saves move the version on.
  }, []);
  useEffect(() => {
    if (open) return;
    if (current) {
      setOpen(true);
      return;
    }
    const save = saveOnItsWay(entryId);
    if (!save) {
      router.refresh();
      return;
    }
    let here = true;
    const next = () => {
      if (here) setAnswered((n) => n + 1);
    };
    save.then(next, next);
    return () => {
      here = false;
    };
  }, [open, current, initialVersion, answered, entryId, router]);
  return current ? <EntryForm openPage={(href) => router.push(href)} {...props} outOfDate={() => initialVersion < lastSeenVersion(entryId)} /> : <OpeningForm inline={props.inline !== undefined} />;
}

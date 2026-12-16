'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type ComponentProps } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { lastSeenVersion, saveOnItsWay } from '../seen-versions';
import { EntryForm } from './EntryForm';

/** How long the page may take to be read again before the editor is offered to load it anew. */
const PATIENCE_MS = 6000;

/**
 * The entry's form, opened only on a draft that is not older than one this browser tab has saved or
 * read. The browser's Back and Forward bring a page back as it was when it was left, from Next.js's own
 * cache: its form would show the older content, and its first save would be refused as if somebody else
 * had changed the entry. Such a page is read again first, and once more if a save this tab was sending
 * landed after that reading; while one is on its way, nothing is opened. Once open, the form stays: its own saves
 * move the version on, and nothing here replaces what is on the screen.
 */
export function CurrentEntryForm(props: ComponentProps<typeof EntryForm>) {
  const { entryId, initialVersion } = props;
  const router = useRouter();
  const isCurrent = () => saveOnItsWay(entryId) === undefined && initialVersion >= lastSeenVersion(entryId);
  const [open, setOpen] = useState(isCurrent);
  const current = open || isCurrent();
  const [answered, setAnswered] = useState(0);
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
  // A read that fails (no connection) answers nothing: the way on is then a plain reload.
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (current) return;
    const timer = setTimeout(() => setLate(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [current]);
  if (current) return <EntryForm {...props} />;
  return (
    <div className={props.inline ? 'intro intro-none' : 'card empty m-12'}>
      <span className="spin" />
      <p role="status" className="text-muted">
        {t.singleton.opening}
      </p>
      {late ? (
        <Button size="sm" onClick={() => window.location.reload()}>
          {t.editor.reload}
        </Button>
      ) : null}
    </div>
  );
}

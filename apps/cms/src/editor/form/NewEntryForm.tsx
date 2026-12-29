'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { entryHref } from '../entry-url';
import { historyPlace, madeFrom, newEntryHref, newSlot } from '../new-entry';
import { saveOnItsWay } from '../seen-versions';
import { EntryForm } from './EntryForm';
import { OpeningForm } from './OpeningForm';

type Props = Omit<ComponentProps<typeof EntryForm>, 'entryId' | 'fresh' | 'initialData' | 'initialVersion'> & {
  /** The page's own random id, made on the server as it was read: the key its entry is made with. */
  pageId: string;
  /** The address's own query (`ANOTHER_PARAM`), which tells this new form from every other, and is the same after a reload. */
  another: string;
  type: string;
};

/**
 * The form of an entry that isn't made yet (WR-12). The browser's Back and Forward bring the page back as the
 * server made it, empty: where its entry has been made since, the entry is opened in its place. A form left
 * just before may still be sending what was written in it: brought back, it waits for the answer, so that what
 * could not be saved is offered here (the tab's copy) and what was saved is not. Only its own: another new
 * entry's form has another slot.
 */
export function NewEntryForm({ pageId: read, another, type, ...props }: Props) {
  // The id it was opened with, though Next.js should read the page again under it: that is no other form, and
  // what is typed in it stays. Another new entry is another page (`anotherNewHref`).
  const [pageId] = useState(read);
  const router = useRouter();
  const slot = newSlot(props.tenant.id, type, another);
  const [open, setOpen] = useState(() => madeFrom(pageId) === undefined && saveOnItsWay(slot) === undefined);
  const [answered, setAnswered] = useState(0);
  // Which entry was made at this place in the history, though its page has been read again since.
  const [there, setThere] = useState<string | undefined>();
  useEffect(() => {
    const entryId = madeFrom(pageId) === undefined ? madeFrom(historyPlace() ?? pageId) : undefined;
    if (entryId === undefined) return;
    setThere(entryId);
    setOpen(false);
  }, [pageId]);
  // Asked for once: a second reading would come after the entry's form is open, and could take its place
  // under what is being typed.
  const asked = useRef(false);
  useEffect(() => {
    if (open || asked.current) return;
    const save = saveOnItsWay(slot);
    if (save) {
      let here = true;
      const next = () => {
        if (here) setAnswered((n) => n + 1);
      };
      save.then(next, next);
      return () => {
        here = false;
      };
    }
    const entryId = there ?? madeFrom(pageId);
    if (entryId === undefined) {
      setOpen(true);
      return;
    }
    asked.current = true;
    const href = entryHref(props.tenant.slug, type, { id: entryId });
    // The address may be the entry's already, over the page as it was: then it is the page that is read again.
    if (window.location.pathname === href) router.refresh();
    else router.replace(href);
  }, [open, answered, there, slot, pageId, props.tenant.slug, type, router]);
  if (!open) return <OpeningForm />;
  /** An entry made after the editor left the form: a list that was read before it is read again. Only a list: a form is never read again under what is typed in it. */
  const madeAway = () => {
    const base = `/t/${encodeURIComponent(props.tenant.slug)}`;
    if ([base, `${base}/${encodeURIComponent(type)}`].includes(window.location.pathname)) router.refresh();
  };
  return <EntryForm openPage={(href) => router.push(href)} {...props} entryId={null} fresh={{ pageId, type, slot, href: newEntryHref(props.tenant.slug, type), madeAway }} initialData={NOTHING} initialVersion={1} />;
}

const NOTHING: Record<string, unknown> = {};

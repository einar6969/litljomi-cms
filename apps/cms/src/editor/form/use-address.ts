'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { automaticAddressAction, chooseAddressAction, readAddressAction } from '@/app/(editor)/t/[tenant]/address-actions';
import { t } from '@/i18n/is';
import type { Address, AddressRefusal, AddressResult } from '../address';

const a = t.address;

const WORDS: Record<AddressRefusal, string> = {
  empty: a.empty,
  taken: a.taken,
  published: a.published,
  scheduled: a.scheduled,
  publishing: a.publishing,
  auth: t.editor.signedOut,
  error: a.failed,
};

export type Addressing = {
  /** The address as the page last read it: null while the entry has none to show, undefined when it could not be read. */
  address: Address | null | undefined;
  busy: boolean;
  /** Chooses what was typed. Null once it is saved, else what to say. */
  choose: (typed: string) => Promise<string | null>;
  /** The address follows the title again. The same. */
  giveUp: () => Promise<string | null>;
  /** Reads it again, for it may have been changed elsewhere. */
  read: () => void;
  /** What was just done, for a screen reader. */
  said: string;
};

/** The dialog closes first: a region behind an open one is not read out. */
const SAY_AFTER_MS = 400;

/**
 * The address an entry will have, for the page that shows it until the first publication (decision 122.6). Null where it can't be
 * chosen: the module doesn't allow it, the entry isn't made yet, or it has been published, here or as the page was read.
 *
 * An automatic address follows the title, so it is read again after each save that changed the title (`savedTitle`: what
 * the last one of this page saved); not while a publish is on its way, which a read would hold up and which makes it needless. `settle`: what waits in the form is saved first, so that an address given up follows the title on the screen.
 */
export function useAddress({
  entryId,
  offered,
  initial,
  published,
  publishing,
  savedTitle,
  settle,
  choose = chooseAddressAction,
  automatic = automaticAddressAction,
  load = readAddressAction,
}: {
  entryId: string | null;
  offered: boolean;
  initial: Address | null | undefined;
  published: boolean;
  publishing: boolean;
  savedTitle: string | null;
  settle: () => Promise<boolean>;
  choose?: typeof chooseAddressAction;
  automatic?: typeof automaticAddressAction;
  load?: typeof readAddressAction;
}): Addressing | null {
  const [address, setAddress] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  // Once published, never again: an entry that is taken off its site keeps its address.
  const [over, setOver] = useState(published);
  if (published && !over) setOver(true);
  const on = offered && !over && entryId !== null;

  // The newest answer wins, whichever way it was asked for.
  const asked = useRef(0);
  const read = useCallback(() => {
    if (entryId === null) return;
    const mine = ++asked.current;
    load(entryId)
      .catch(() => undefined)
      .then((now) => {
        if (mine === asked.current) setAddress(now);
      });
  }, [entryId, load]);
  const readFor = useRef({ entryId, savedTitle });
  useEffect(() => {
    if (!on || publishing || (readFor.current.entryId === entryId && readFor.current.savedTitle === savedTitle)) return;
    readFor.current = { entryId, savedTitle };
    read();
  }, [on, publishing, entryId, savedTitle, read]);

  const sending = useRef(false);
  const change = async (send: (id: string) => Promise<AddressResult>, done: string): Promise<string | null> => {
    if (entryId === null || sending.current) return a.failed;
    sending.current = true;
    setBusy(true);
    setSaid('');
    const mine = ++asked.current;
    try {
      const result = await send(entryId);
      if (!result.ok) return WORDS[result.code];
      if (mine === asked.current) setAddress(result.address);
      setTimeout(() => setSaid(done), SAY_AFTER_MS);
      return null;
    } catch {
      // The answer is lost, not always the change.
      read();
      return a.failed;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  if (!on) return null;
  return {
    address,
    busy,
    read,
    said,
    choose: (typed) => change((id) => choose(id, typed), a.chosenSaid),
    giveUp: () =>
      change(async (id) => {
        // A save that fails says so itself, and the address then follows the title as it is saved.
        await settle().catch(() => false);
        return automatic(id);
      }, a.automaticSaid),
  };
}

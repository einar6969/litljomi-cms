'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { automaticAddressAction, chooseAddressAction, readAddressAction } from '@/app/(editor)/t/[tenant]/address-actions';
import { t } from '@/i18n/is';
import { isAddress, type AddressRead, type AddressRefusal, type AddressResult, type ShownAddress } from '../address';

const a = t.address;

const WORDS: Record<AddressRefusal, string> = {
  empty: a.empty,
  taken: a.taken,
  published: a.published,
  trashed: a.trashed,
  scheduled: a.scheduled,
  publishing: a.publishing,
  auth: t.editor.signedOut,
  error: a.failed,
};

export type Addressing = {
  /** The address as the page last read it, or why there is none to change; undefined when it could not be read. */
  address: AddressRead | undefined;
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

/** What a publication carries of the address (decision 122.6), for the form that asks for one. */
export type AddressShown = {
  /** As „Birta“ or „Velja tíma“ is pressed, before what waits is saved: what the page shows now. */
  press: () => void;
  /**
   * Asks for the publication with what the page showed. Where that was an older title's (saved on the way, or just before the press
   * with its address still being read), or the entry was only just made, the address is read and shown first: one that moved with that title is then the one carried, and one somebody chose meanwhile is not,
   * so the server refuses. `first` false: the answer to what was asked first (AskFirst), which carries the first press's.
   */
  ask: <T extends object>(id: string, first: boolean, request: (shown: ShownAddress | undefined) => Promise<T>) => Promise<T | { error: 'error' }>;
};

/** The dialog closes first: a region behind an open one is not read out. */
const SAY_AFTER_MS = 400;

const shownOf = (read: AddressRead | undefined): ShownAddress | undefined => (isAddress(read) ? { slug: read.slug, chosen: read.chosen } : undefined);

/**
 * The address an entry will have, for the page that shows it until the first publication (decision 122.6). `addressing` is null where there
 * is none to show: the module doesn't allow a choice, the entry isn't made yet, or it has been published, here or as the page was read.
 *
 * An automatic address follows the title, so it is read again after each save that changed the title (`savedTitle`: what
 * the last one of this page saved; `titleNow`: the same, before React has drawn it); not while a publish is on its way, which reads it
 * itself if it must (`shown.ask`). It is read again too whenever a change or a publication was refused, or its answer never came: what is
 * shown is then what may be wrong. `settle`: what waits in the form is saved first, so that an address given up follows the title on the screen.
 */
export function useAddress({
  entryId,
  offered,
  initial,
  published,
  publishing,
  savedTitle,
  titleNow,
  settle,
  choose = chooseAddressAction,
  automatic = automaticAddressAction,
  load = readAddressAction,
}: {
  entryId: string | null;
  offered: boolean;
  initial: AddressRead | undefined;
  published: boolean;
  publishing: boolean;
  savedTitle: string | null;
  titleNow: () => string | null;
  settle: () => Promise<boolean>;
  choose?: typeof chooseAddressAction;
  automatic?: typeof automaticAddressAction;
  load?: typeof readAddressAction;
}): { addressing: Addressing | null; shown: AddressShown } {
  const [address, setAddress] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  // Once published, never again: an entry that is taken off its site keeps its address.
  const [over, setOver] = useState(published);
  if (published && !over) setOver(true);
  const on = offered && !over && entryId !== null;

  // What the page shows, for what happens between two drawings of it, and the title this form had saved as that was asked for: until a
  // read for a newer title has answered, what is shown is the older one's.
  const known = useRef({ address: initial, title: savedTitle });
  const show = useCallback((now: AddressRead | undefined, title: string | null) => {
    known.current = { address: now, title };
    setAddress(now);
  }, []);
  // The newest answer wins, whichever way it was asked for.
  const asked = useRef(0);
  const readOf = useCallback(
    async (id: string, put: typeof show): Promise<AddressRead | undefined> => {
      const mine = ++asked.current;
      const title = titleNow();
      const now = await load(id).catch(() => undefined);
      if (mine === asked.current) put(now, title);
      return now;
    },
    [load, titleNow],
  );
  const read = useCallback(() => {
    if (entryId !== null) void readOf(entryId, show);
  }, [entryId, readOf, show]);
  // What it was last asked for, answered or not, so that each title is read once.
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
    const title = titleNow();
    try {
      const result = await send(entryId);
      if (!result.ok) {
        // Nothing was asked of the database for `empty`; any other answer says that the page may not know how it stands.
        if (result.code !== 'empty') read();
        return WORDS[result.code];
      }
      if (mine === asked.current) show(result.address, title);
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

  type Carried = { shown: ShownAddress | undefined; title: string | null };
  const pressed = useRef<Carried>({ shown: undefined, title: null });
  const carried = useRef<Carried>({ shown: undefined, title: null });
  const press = useCallback(() => void (pressed.current = { shown: shownOf(known.current.address), title: known.current.title }), []);
  const ask = useCallback(
    async <T extends object>(id: string, first: boolean, request: (shown: ShownAddress | undefined) => Promise<T>): Promise<T | { error: 'error' }> => {
      if (first) carried.current = pressed.current;
      const title = titleNow();
      // Shown for an older title than the one saved: by this press, or just before it, with its address still being read.
      if (carried.current.shown === undefined || carried.current.title !== title) {
        readFor.current = { entryId: id, savedTitle: title };
        // Drawn before the request goes, not with it.
        const now = await readOf(id, (found, of) => flushSync(() => show(found, of)));
        if (now === undefined) return { error: 'error' };
        const fresh = shownOf(now);
        const before = carried.current.shown;
        // The title's own is the one carried. One that somebody chose, or gave up, is not: then what was shown, which may be none at all.
        const moved = fresh !== undefined && !fresh.chosen && before?.chosen !== true;
        // Given up elsewhere where the module no longer lets one be chosen: there is then none to show (null), but this page showed one.
        const none = fresh === undefined && !(now === null && before?.chosen === true);
        carried.current = { shown: none || moved ? fresh : (before ?? { slug: null, chosen: false }), title };
      }
      let refused = true;
      try {
        const answer = await request(carried.current.shown);
        refused = 'error' in answer;
        return answer;
      } finally {
        if (refused) void readOf(id, show);
      }
    },
    [readOf, show, titleNow],
  );

  return {
    shown: { press, ask },
    addressing: on
      ? {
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
        }
      : null,
  };
}

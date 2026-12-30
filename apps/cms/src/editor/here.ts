'use client';

import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';

// „I am here“ (PP-06, NV-07; decision 117): how a page of the editor tells the route `t/[tenant]/here` of its
// reader's visit and of the entry they have open, and learns who else has that entry open now.

/** How often an entry in view is said to be open. The database counts one for 90 seconds (20270101100000_people.sql). */
export const HERE_MS = 30_000;
/** How often a page that is only read says the visit goes on, as it is shown again. */
export const VISIT_MS = 10 * 60_000;

const answer = z.object({ others: z.array(z.uuid()) });

type Message = { user: string } | { user: string; open: { id: string; version: number } } | { user: string; close: string };

/** Says it, without the page's own address, which names the entry (117.3). The accounts that have the entry open, `gone` when it is no use to ask again (no such entry), or null for any other failure. A lost session is one of those: 401, or the proxy's way to sign in (`opaqueredirect`). */
async function say(tenantSlug: string, message: Message, keepalive = false): Promise<string[] | 'gone' | null> {
  try {
    const response = await fetch(`/t/${encodeURIComponent(tenantSlug)}/here`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(message), credentials: 'same-origin', cache: 'no-store', redirect: 'manual', referrerPolicy: 'no-referrer', keepalive });
    if (response.status === 404) return 'gone';
    if (response.type === 'opaqueredirect' || response.status !== 200) return null;
    const read = answer.safeParse(await response.json());
    return read.success ? read.data.others : null;
  } catch {
    return null;
  }
}

/**
 * Who else has this entry open: said and asked as the page is shown and every 30 seconds while it is in view, and
 * once more, that it was left, as it goes. A hidden tab says nothing, so it stops counting within 90 seconds. An
 * answer that fails leaves nobody named, since who was there a while ago is not who is there; it is asked again, so
 * that it goes on once an editor whose session was lost has signed in again. `entryId` null: a new
 * entry that isn't made yet, which nobody else can have open.
 */
export function useOthersHere({ tenantSlug, userId, entryId, version }: { tenantSlug: string; userId: string; entryId: string | null; version: number }): readonly string[] {
  const [others, setOthers] = useState<readonly string[]>([]);
  const versionNow = useRef(version);
  versionNow.current = version;
  useEffect(() => {
    if (entryId === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let run = 0;
    let over = false;
    const beat = async () => {
      clearTimeout(timer);
      const mine = ++run;
      if (over || document.visibilityState === 'hidden') return;
      const said = await say(tenantSlug, { user: userId, open: { id: entryId, version: versionNow.current } });
      if (mine !== run) return;
      setOthers((last) => (Array.isArray(said) ? (same(last, said) ? last : said) : last.length === 0 ? last : []));
      if (said === 'gone') over = true;
      else timer = setTimeout(() => void beat(), HERE_MS);
    };
    const leave = () => {
      clearTimeout(timer);
      run += 1;
      if (!over) void say(tenantSlug, { user: userId, close: entryId }, true);
    };
    const shown = () => void beat();
    // A page the browser keeps for „back“ comes to life again without being mounted.
    const back = (event: PageTransitionEvent) => event.persisted && void beat();
    void beat();
    document.addEventListener('visibilitychange', shown);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', back);
    return () => {
      document.removeEventListener('visibilitychange', shown);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', back);
      leave();
      setOthers([]);
    };
  }, [tenantSlug, userId, entryId]);
  return others;
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** Notes the reader's visit on a page that shows no entry (the start page, a list): as it is shown, and when it is shown again later. Draws nothing. */
export function NoteVisit({ tenantSlug, userId }: { tenantSlug: string; userId: string }) {
  useEffect(() => {
    let last = 0;
    const note = () => {
      if (document.visibilityState === 'hidden' || Date.now() - last < VISIT_MS) return;
      last = Date.now();
      void say(tenantSlug, { user: userId });
    };
    note();
    document.addEventListener('visibilitychange', note);
    return () => document.removeEventListener('visibilitychange', note);
  }, [tenantSlug, userId]);
  return null;
}

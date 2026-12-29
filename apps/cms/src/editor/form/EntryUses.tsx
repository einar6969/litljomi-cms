'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import type { EntryUse } from '../server/entry-uses';
import { loadUsesCount } from './uses-loader';

/** How many entries the card shows before „Sýna allar“. */
const FIRST = 8;

const TITLE_ID = 'entry-uses-title';

/**
 * „Færslur sem vísa hingað“ (ST-06): the entries whose draft or published version refers to this one,
 * as the page read them. Nothing here says that the site shows any of it (§7.4). With no references
 * there is no card. A failed read (null) is said, never taken for none.
 */
export function EntryUses({ uses }: { uses: readonly EntryUse[] | null }) {
  const u = t.entries.uses;
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  if (uses === null) return <p className="help uses-failed">{u.failed}</p>;
  if (uses.length === 0) return null;
  const shown = all ? uses : uses.slice(0, FIRST);
  return (
    <section className="ed-sec" aria-labelledby={TITLE_ID} data-testid="entry-uses">
      <div className="ed-sec-h">
        <h2 id={TITLE_ID}>{u.title}</h2>
      </div>
      <ul className="uses" ref={list}>
        {shown.map((use) => (
          <li key={use.entryId}>
            <span className="min-w-0">
              <Link href={use.href} className={use.title ? 't' : 't text-muted'}>
                {use.title ?? t.entries.untitled}
              </Link>
              {use.typeLabel === use.title ? null : <span className="help">{use.typeLabel}</span>}
            </span>
            <span className="help">{[...(use.published ? [u.published] : []), ...(use.draft ? [u.draft] : [])].join(' · ')}</span>
          </li>
        ))}
      </ul>
      {shown.length < uses.length ? (
        <Button
          size="sm"
          className="self-start"
          onClick={() => {
            setAll(true);
            // The button goes: the focus moves on to the first row it brought.
            requestAnimationFrame(() => list.current?.querySelectorAll<HTMLAnchorElement>('a')[FIRST]?.focus());
          }}
        >
          {u.all.replace('{n}', String(uses.length))}
        </Button>
      ) : null}
    </section>
  );
}

/**
 * The line „Taka af vef“ and „Eyða færslu“ add to their question when other entries refer to this one:
 * how many do now, read as the question opens, since a colleague may have changed that since the page was
 * read. Nothing until the answer comes, when none do, or when it can't be read. `known`: the page's own card
 * has references, so the line's room is kept from the start, without the card's number, and the buttons don't
 * move as the answer comes. The room goes only when the answer is that there are none.
 */
export function UsesLine({ entryId, known = false }: { entryId: string; known?: boolean }) {
  const u = t.entries.uses;
  // Null: not answered, or not read.
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    void loadUsesCount(entryId).then((count) => live && setN(count));
    return () => {
      live = false;
    };
  }, [entryId]);
  const room = known && n !== 0;
  // There from the start, so that what comes into it is read out; empty, it takes no room in the question unless some is kept.
  return (
    <p aria-live="polite" data-room={room ? '' : undefined} className={room ? 'min-h-[1lh]' : 'empty:-mt-4'}>
      {n === null || n === 0 ? null : (n % 10 === 1 && n % 100 !== 11 ? u.askOne : u.askMany).replace('{n}', String(n))}
    </p>
  );
}

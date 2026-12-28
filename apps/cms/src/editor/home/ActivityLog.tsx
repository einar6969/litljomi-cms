'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ACTIVITY_OPENED } from '@/editor/activity';
import type { ActivityAnswer, ActivityItem, ActivityLine } from '@/editor/activity-line';
import { EntryPicture, useEntryPictures, type Pictures } from '@/editor/EntryThumb';
import type { ActivityCursor, ActivityRowKind } from '@/editor/history';
import { isSingular } from '@/editor/overview';
import { readJson } from '@/editor/read-fetch';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon, type IconName } from '@/ui/Icon';
import { LinkPending } from '@/ui/LinkPending';
import { Notice } from '@/ui/Notice';
import { Avatar } from './Avatar';

const h = t.home;

const ICONS: Record<ActivityRowKind, IconName> = { published: 'globe', withdrawn: 'eyeOff', saved: 'pencil', moved: 'reorder', trashed: 'trash', untrashed: 'restore', details: 'images' };

/** The page of activity that starts at `before` (null: the newest), worded by the server; null when it could not be read. */
async function loadOlder(tenantSlug: string, before: ActivityCursor | null, showWaiting: boolean): Promise<ActivityAnswer | null> {
  const query = new URLSearchParams({ ...before, ...(showWaiting ? { breytingar: '1' } : {}) });
  const answer = await readJson(`/t/${encodeURIComponent(tenantSlug)}/account/activity?${query.toString()}`);
  const body = answer.ok ? (answer.body as Partial<ActivityAnswer> | null) : null;
  return Array.isArray(body?.lines) ? { lines: body.lines, next: body.next ?? null } : null;
}

/** The control in a row, or the row itself where nothing opens. */
const focusRow = (row: HTMLElement | null | undefined) => (row?.querySelector<HTMLElement>('a, button') ?? row)?.focus();

function Item({ item, pictures }: { item: ActivityItem; pictures: Pictures }) {
  const inside = (
    <>
      {item.picture === undefined ? null : <EntryPicture pictures={pictures} assetId={item.picture} />}
      <span className="home-ev-t">
        <span className="home-ev-title">
          {item.title}
          {item.href ? <LinkPending /> : null}
        </span>
        {item.detail ? <span className="home-ev-sub">{item.detail}</span> : null}
      </span>{' '}
      <time dateTime={item.at} className="home-ev-time num">
        {item.time}
      </time>
    </>
  );
  return (
    <li tabIndex={item.href ? undefined : -1}>
      {item.href ? (
        <Link href={item.href} prefetch={false} className="home-ev-item">
          {inside}
        </Link>
      ) : (
        <span className="home-ev-item">{inside}</span>
      )}
    </li>
  );
}

/** What a line opens to: its first entries, and the rest on request. */
function Items({ id, items, pictures, all, onAll }: { id: string; items: ActivityItem[]; pictures: Pictures; all: boolean; onAll: () => void }) {
  const list = useRef<HTMLUListElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (all && asked.current) focusRow(list.current?.children[ACTIVITY_OPENED] as HTMLElement | undefined);
    asked.current = false;
  }, [all]);
  return (
    <div id={id} className="home-ev-items">
      <ul ref={list}>
        {(all ? items : items.slice(0, ACTIVITY_OPENED)).map((item) => (
          <Item key={item.key} item={item} pictures={pictures} />
        ))}
      </ul>
      {!all && items.length > ACTIVITY_OPENED ? (
        <button
          type="button"
          className="home-ev-rest"
          onClick={() => {
            asked.current = true;
            onAll();
          }}
        >
          {h.showMore.replace('{n}', String(items.length - ACTIVITY_OPENED))}
        </button>
      ) : null}
    </div>
  );
}

/** One line: a link to what it is about, or a button that opens it to each of the things it is about. */
function Line({ line, tenantSlug }: { line: ActivityLine; tenantSlug: string }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const id = useId();
  const items = line.items;
  const visible = open ? (all ? items : items.slice(0, ACTIVITY_OPENED)) : [];
  const pictures = useEntryPictures(tenantSlug, [...line.pictures, ...visible.map((item) => item.picture)]);
  const inside: ReactNode = (
    <>
      <span className="home-ev-av">
        <Avatar who={line.who} />
        <span className={`home-ev-badge${line.proven ? ' home-ev-proven' : ''}`} aria-hidden="true">
          <Icon name={ICONS[line.kind]} />
        </span>
      </span>
      <span className="home-ev-t">
        {line.lead ? <span className="home-ev-who">{line.lead} </span> : null}
        <span className="home-ev-title">
          {line.what}
          {line.href ? <LinkPending /> : null}
        </span>
        {line.tail ? <span className="home-ev-who"> {line.tail}</span> : null}{' '}
        <span className="home-ev-sub">
          {line.meta.map((part) => `${part} · `).join('')}
          {line.times}
          {line.from ? (
            <>
              <time dateTime={line.from.at} className="num">
                {line.from.time}
              </time>
              –
            </>
          ) : null}
          <time dateTime={line.to.at} className="num">
            {line.to.time}
          </time>
        </span>
      </span>
      {line.pictures.length > 0 ? (
        <span className="home-ev-pics">
          {line.pictures.map((picture, i) => (
            <EntryPicture key={i} pictures={pictures} assetId={picture} />
          ))}
        </span>
      ) : null}
    </>
  );
  if (items.length > 0) {
    return (
      <>
        <button type="button" className="home-ev" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
          {inside}
          <span className="home-ev-open" aria-hidden="true">
            <Icon name="chevronDown" />
          </span>
        </button>
        {open ? <Items id={id} items={items} pictures={pictures} all={all} onAll={() => setAll(true)} /> : null}
      </>
    );
  }
  return line.href ? (
    <Link href={line.href} prefetch={false} className="home-ev">
      {inside}
    </Link>
  ) : (
    <div className="home-ev">{inside}</div>
  );
}

const Skeleton = () => (
  <div className="home-ev-wait" aria-hidden="true">
    {[0, 1].map((i) => (
      <span key={i} className="home-ev">
        <span className="home-ph" />
        <span className="home-ev-t">
          <span className="home-ph" />
          <span className="home-ph" />
        </span>
        <span className="home-ph row-thumb" />
      </span>
    ))}
  </div>
);

type Props = {
  tenantSlug: string;
  /** The first page's lines, of which it opens with `opened`: „Sýna eldri“ shows the rest before it reads more. */
  first: ActivityLine[];
  opened: number;
  /** Where the page after them starts; null when nothing older is recorded. */
  next: ActivityCursor | null;
  /** The first page could not be read: nothing is claimed, and it can be asked for again. */
  failed: boolean;
  /** The page lists every entry that waits (`?breytingar=1`): their saves are left out here. */
  showWaiting: boolean;
};

/**
 * „Virkni“ (decision 111.5; boards S72Virkni and S72Eldri): the lines by day, and „Sýna eldri“, which adds
 * older ones below in their place, says how many, and takes the focus to the first of them: to its day's
 * heading, or to the line itself where its day was begun above.
 */
export function ActivityLog({ tenantSlug, first, opened, next: from, failed: unread, showWaiting }: Props) {
  const [log, setLog] = useState({ lines: first, shown: opened, next: from });
  const [phase, setPhase] = useState<'idle' | 'loading' | 'failed'>(unread ? 'failed' : 'idle');
  const [added, setAdded] = useState<number | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLParagraphElement>(null);
  /** The number of lines that stood before the ones to focus; null when nothing was asked for. */
  const before = useRef<number | null>(null);
  const { lines, shown, next } = log;

  useEffect(() => {
    if (before.current === null || phase !== 'idle') return;
    const row = body.current?.querySelectorAll<HTMLElement>('[data-line]')[before.current];
    before.current = null;
    if (!row) end.current?.focus();
    else if (row.previousElementSibling) focusRow(row);
    else row.closest('.home-day')?.querySelector<HTMLElement>('h3')?.focus();
  }, [log, phase]);

  const older = async () => {
    if (phase === 'loading') return;
    setAdded(null);
    if (shown < lines.length) {
      before.current = shown;
      setLog({ lines, shown: lines.length, next });
      setAdded(lines.length - shown);
      return;
    }
    setPhase('loading');
    const page = await loadOlder(tenantSlug, next, showWaiting);
    if (!page) return setPhase('failed');
    before.current = lines.length;
    const all = [...lines, ...page.lines];
    setLog({ lines: all, shown: all.length, next: page.next });
    setPhase('idle');
    setAdded(page.lines.length);
  };

  const days: ActivityLine[][] = [];
  for (const line of lines.slice(0, shown)) {
    const day = days.at(-1);
    if (day?.[0]?.day === line.day) day.push(line);
    else days.push([line]);
  }
  const more = shown < lines.length || next !== null || (unread && phase !== 'idle');

  return (
    <section className="home-card home-activity" aria-labelledby="home-activity-h">
      <div className="home-card-h">
        <h2 id="home-activity-h">{h.activity}</h2>
      </div>
      {opened === 0 && !unread ? <p className="home-empty">{h.noActivity}</p> : null}
      <div ref={body}>
        {days.map((day) => (
          <div key={day[0]!.day} className="home-day">
            <h3 className="home-day-h" tabIndex={-1}>
              {day[0]!.dayLabel}
            </h3>
            <ul className="home-evs">
              {day.map((line) => (
                <li key={line.key} data-line="" tabIndex={line.href || line.items.length > 0 ? undefined : -1}>
                  <Line line={line} tenantSlug={tenantSlug} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {phase === 'loading' ? <Skeleton /> : null}
      {phase === 'failed' ? (
        <Notice tone="error" role="alert">
          {unread && lines.length === 0 ? h.failed : h.olderFailed}
        </Notice>
      ) : null}
      <div className="home-ev-foot">
        {more ? (
          <Button variant="quiet" className="home-ev-older" aria-disabled={phase === 'loading'} onClick={() => void older()}>
            {phase === 'loading' ? (
              h.olderLoading
            ) : phase === 'failed' ? (
              h.olderRetry
            ) : (
              <>
                <Icon name="chevronDown" />
                {h.older}
              </>
            )}
          </Button>
        ) : (
          <p ref={end} className="home-empty" tabIndex={-1}>
            {h.olderNone}
          </p>
        )}
      </div>
      <p role="status" className="sr-only">
        {added ? (isSingular(added) ? h.olderAddedOne : h.olderAddedMany).replace('{n}', String(added)) : ''}
      </p>
    </section>
  );
}

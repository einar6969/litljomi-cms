'use client';

import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { EntryThumb } from '@/editor/EntryThumb';
import { findActions, runEntryAction, useOpenEntry, type EntryActionId } from '@/editor/entry-actions';
import { aroundMatch, type SearchAnswer, type SearchHit } from '@/editor/search';
import type { NewEntryType } from '@/editor/structure';
import { useCreateEntry } from '@/editor/use-create-entry';
import { t } from '@/i18n/is';
import { Dialog } from './Dialog';
import { Icon, type IconName } from './Icon';

/** A place in the editor the palette can go to without searching: a content type, the library, the trash. */
export type SearchPlace = { label: string; href: string; icon: IconName };

/** What choosing a row does: goes to an address, starts an action of the open entry, or makes an entry of a type. */
type Chosen = { href: string } | { action: EntryActionId } | { create: string };
/** A row of the list. `key` is its own while the palette is open, so the marked row stays the marked one as others arrive. */
type Option = { key: string; does: Chosen; body: ReactNode };
type Group = { heading: string; options: Option[] };

const DEBOUNCE_MS = 200;
const MIN = 2;
const NOTHING: SearchAnswer = { hits: [], more: false, files: [], moreFiles: false };

const fold = (text: string) => text.toLocaleLowerCase('is');

const tile = (icon: IconName) => (
  <span className="icon-tile">
    <Icon name={icon} />
  </span>
);

/** An icon and a name: a place, an action, a file, a type to make an entry of. */
const named = (icon: IconName, label: string) => (
  <>
    {tile(icon)}
    <span className="search-t">{label}</span>
  </>
);

/** The line of the text that was found, with what was asked for marked in it. */
function Snippet({ text, query }: { text: string; query: string }) {
  const parts = aroundMatch(text, query);
  return (
    <span className="search-snippet">
      {parts ? (
        <>
          {parts[0]}
          <mark>{parts[1]}</mark>
          {parts[2]}
        </>
      ) : (
        text
      )}
    </span>
  );
}

/**
 * Universal search (Einar, 2026-12-18; decision 113.4): Cmd/Ctrl+K or the sidebar's „Leita“. Loaded on
 * first open (ui/Sidebar.tsx), so no page pays for it. With nothing typed it lists the entries this
 * editor saved last, read once as it opens (a read that fails leaves them out), and the places. What is
 * typed narrows the places and finds the open entry's actions (editor/entry-actions.ts), both here with
 * nothing read; from two characters the tenant's entries, by title and text, and its files are searched
 * through the `search` route, 200 ms after the last keystroke, the request before aborted. No search is
 * kept: each asks afresh. What is typed also finds the types a new entry can be made of (`creates`), last
 * in the list and never marked by themselves, so that a quick Enter after a search makes nothing. An
 * action starts once the palette has closed, so what it opens takes the focus and keeps it. A combobox
 * over one listbox: the arrows move, Enter opens, Escape closes.
 */
export default function SearchPalette({ tenantSlug, places, creates = [], onClosed, returnFocus }: { tenantSlug: string; places: SearchPlace[]; creates?: NewEntryType[]; onClosed: () => void; returnFocus: RefObject<HTMLElement | null> }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState('');
  const [result, setResult] = useState<SearchAnswer | 'error' | null>(null);
  const [recent, setRecent] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  // The row the editor moved to, by its key; null until then, where the first is marked.
  const [moved, setMoved] = useState<string | null>(null);
  const query = q.trim();
  const base = `/t/${encodeURIComponent(tenantSlug)}`;
  const openEntry = useOpenEntry();

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${base}/search?recent=1`, { signal: controller.signal, headers: { accept: 'application/json' } })
      .then(async (response) => (response.ok ? (((await response.json()) as { hits?: SearchHit[] }).hits ?? []) : []))
      .catch(() => [])
      .then((hits) => {
        if (!controller.signal.aborted) setRecent(hits);
      });
    return () => controller.abort();
  }, [base]);

  useEffect(() => {
    setResult(null);
    setMoved(null);
    if (query.length < MIN) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`${base}/search?q=${encodeURIComponent(query)}`, { signal: controller.signal, headers: { accept: 'application/json' } })
        .then(async (response) => (response.ok ? { ...NOTHING, ...((await response.json()) as Partial<SearchAnswer>) } : ('error' as const)))
        .catch((error: unknown) => (controller.signal.aborted ? null : ('error' as const)))
        .then((next) => {
          if (next === null || controller.signal.aborted) return;
          setResult(next);
          setLoading(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [base, query]);

  const { state: creating, create, clear } = useCreateEntry(tenantSlug);
  // A failure is about what was chosen, not about what is typed next.
  useEffect(clear, [clear, query]);

  const found = result && result !== 'error' ? result : NOTHING;
  const actions = useMemo(() => findActions(query, openEntry), [query, openEntry]);
  const shownPlaces = useMemo(() => (query === '' ? places : places.filter((place) => fold(place.label).includes(fold(query)))), [places, query]);
  const shownCreates = useMemo(() => (query === '' ? [] : creates.filter((type) => fold(`${type.create} ${type.label}`).includes(fold(query)))), [creates, query]);

  const entry = (hit: SearchHit): Option => ({
    key: `entry:${hit.id}`,
    does: { href: hit.href },
    body: (
      <>
        {hit.pictured ? <EntryThumb tenantSlug={tenantSlug} assetId={hit.thumb} /> : <span className="row-thumb search-thumb-none" aria-hidden="true" />}
        <span className="search-t">
          <span className="search-title">{hit.title || t.entries.untitled}</span>
          {hit.snippet ? <Snippet text={hit.snippet} query={query} /> : null}
          <span className="search-meta">{[hit.typeLabel === hit.title ? null : hit.typeLabel, t.entries.statuses[hit.status as keyof typeof t.entries.statuses] ?? null].filter(Boolean).join(' · ')}</span>
        </span>
      </>
    ),
  });
  // What Enter may take unasked, and after it what only a choice does: making an entry.
  const reachable: Group[] = [
    { heading: t.search.recent, options: query === '' ? recent.map(entry) : [] },
    { heading: t.search.actions, options: actions.found.map(({ id, label, icon }) => ({ key: `action:${id}`, does: { action: id }, body: named(icon, label) })) },
    { heading: t.search.places, options: shownPlaces.map(({ href, icon, label }) => ({ key: `place:${href}`, does: { href }, body: named(icon, label) })) },
    { heading: t.search.entries, options: found.hits.map(entry) },
    {
      heading: t.search.files,
      options: [
        ...found.files.map((file): Option => ({
          key: `file:${file.id}`,
          does: { href: file.href },
          body: (
            <>
              {tile(file.kind === 'image' ? 'image' : 'file')}
              <span className="search-t">
                <span className="search-title">{file.filename}</span>
              </span>
            </>
          ),
        })),
        ...(found.moreFiles ? [{ key: 'files', does: { href: `${base}/assets?q=${encodeURIComponent(query)}` }, body: named('search', t.search.moreFiles) }] : []),
      ],
    },
  ];
  const chosen: Group = { heading: t.search.creates, options: shownCreates.map((type) => ({ key: `create:${type.type}`, does: { create: type.type }, body: named(type.icon, type.create) })) };
  const groups = [...reachable, chosen].filter((group) => group.options.length > 0);
  const options = groups.flatMap((group) => group.options);
  const first = reachable.flatMap((group) => group.options)[0];
  // The option Enter takes. None where the only ones would make an entry: that is chosen, never met.
  const active = options.find((option) => option.key === moved) ?? first;
  const idOf = (option: Option) => `${listId}-${options.indexOf(option)}`;

  // The action chosen, started once the palette has closed.
  const toRun = useRef<EntryActionId | null>(null);
  const closed = () => {
    onClosed();
    if (toRun.current) runEntryAction(toRun.current);
  };
  const go = async ({ does }: Option, close: () => void) => {
    if (creating === 'creating') return;
    if ('href' in does) router.push(does.href);
    else if ('action' in does) toRun.current = does.action;
    // A failure is said here, with the search still open.
    else if (!(await create(does.create))) return;
    close();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>, close: () => void) => {
    if (options.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const down = event.key === 'ArrowDown';
      const at = active ? options.indexOf(active) : down ? -1 : options.length;
      const next = options[(at + (down ? 1 : options.length - 1)) % options.length]!;
      setMoved(next.key);
      document.getElementById(idOf(next))?.scrollIntoView?.({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active) void go(active, close);
    }
  };

  let status: string | null = null;
  if (query.length > 0 && query.length < MIN) status = t.search.minChars;
  else if (creating === 'creating') status = t.entries.creating;
  else if (creating === 'failed') status = t.entries.createFailed;
  else if (loading) status = t.search.loading;
  else if (result === 'error') status = t.search.failed;
  // Not beside an action or a place that was found: then something was.
  else if (result && !first) status = t.search.none.replace('{q}', () => query);
  else if (found.more) status = t.search.more;

  return (
    <Dialog title={t.search.title} onClosed={closed} returnFocus={returnFocus} className="dlg-search" testId="search-palette">
      {(close) => (
        <>
          <div className="search-field">
            <Icon name="search" />
            <input
              data-autofocus
              type="search"
              role="combobox"
              aria-expanded={options.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={active ? idOf(active) : undefined}
              aria-label={t.search.label}
              placeholder={t.search.placeholder}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              value={q}
              onChange={(event) => setQ(event.target.value)}
              onKeyDown={(event) => onKeyDown(event, close)}
            />
          </div>
          <ul id={listId} role="listbox" aria-label={t.search.results} className="search-list">
            {groups.map((group) => (
              <Fragment key={group.heading}>
                <li role="presentation" className="search-group">
                  {group.heading}
                </li>
                {group.options.map((option) => (
                  <li key={option.key} id={idOf(option)} role="option" aria-selected={active === option} className="search-opt" onMouseMove={() => setMoved(option.key)} onClick={() => void go(option, close)}>
                    {option.body}
                  </li>
                ))}
              </Fragment>
            ))}
          </ul>
          <div className="search-status" role="status">
            {actions.note ? <p>{actions.note}</p> : null}
            {status ? <p>{status}</p> : null}
          </div>
        </>
      )}
    </Dialog>
  );
}

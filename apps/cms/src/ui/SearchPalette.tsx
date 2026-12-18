'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { EntryThumb } from '@/editor/EntryThumb';
import type { SearchHit } from '@/editor/search';
import type { NewEntryType } from '@/editor/structure';
import { useCreateEntry } from '@/editor/use-create-entry';
import { t } from '@/i18n/is';
import { Dialog } from './Dialog';
import { Icon, type IconName } from './Icon';

/** A place in the editor the palette can go to without searching: a content type, the library, the trash. */
export type SearchPlace = { label: string; href: string; icon: IconName };

type Result = { hits: SearchHit[] } | 'error';

const DEBOUNCE_MS = 200;
const MIN = 2;

const fold = (text: string) => text.toLocaleLowerCase('is');

/**
 * Universal search (Einar, 2026-12-18): Cmd/Ctrl+K or the sidebar's „Leita“. Loaded on first open
 * (ui/Sidebar.tsx), so no page pays for it. The places are filtered here, with nothing read; from two
 * characters the titles of the tenant's entries are searched through the `search` route, 200 ms after
 * the last keystroke, the request before aborted. Nothing is kept: each search asks afresh. What is typed
 * also finds the types a new entry can be made of (`creates`), last in the list and never marked by
 * themselves, so that a quick Enter after a search makes nothing. A combobox over one
 * listbox: the arrows move, Enter opens, Escape closes.
 */
export default function SearchPalette({ tenantSlug, places, creates = [], onClosed, returnFocus }: { tenantSlug: string; places: SearchPlace[]; creates?: NewEntryType[]; onClosed: () => void; returnFocus: RefObject<HTMLElement | null> }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  // The option Enter takes. Null where the only ones would make an entry: that is chosen, never met.
  const [active, setActive] = useState<number | null>(0);
  const query = q.trim();

  useEffect(() => {
    setResult(null);
    if (query.length < MIN) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/t/${encodeURIComponent(tenantSlug)}/search?q=${encodeURIComponent(query)}`, { signal: controller.signal, headers: { accept: 'application/json' } })
        .then(async (response) => {
          if (!response.ok) return 'error' as const;
          const body = (await response.json()) as { hits?: SearchHit[] };
          return { hits: body.hits ?? [] };
        })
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
  }, [tenantSlug, query]);

  const shownPlaces = useMemo(() => (query === '' ? places : places.filter((place) => fold(place.label).includes(fold(query)))), [places, query]);
  const hits = result && result !== 'error' ? result.hits : [];
  const shownCreates = useMemo(() => (query === '' ? [] : creates.filter((type) => fold(`${type.create} ${type.label}`).includes(fold(query)))), [creates, query]);
  const { state: creating, create, clear } = useCreateEntry(tenantSlug);
  // A failure is about what was chosen, not about what is typed next.
  useEffect(clear, [clear, query]);
  type Option = { href: string } | { type: string };
  const options = useMemo<Option[]>(() => [...shownPlaces.map(({ href }) => ({ href })), ...hits.map(({ href }) => ({ href })), ...shownCreates.map(({ type }) => ({ type }))], [shownPlaces, hits, shownCreates]);
  const reachable = shownPlaces.length + hits.length;
  useEffect(() => setActive(reachable > 0 ? 0 : null), [query, result, reachable]);

  const go = async (option: Option | undefined, close: () => void) => {
    if (!option || creating === 'creating') return;
    if ('href' in option) router.push(option.href);
    // A failure is said here, with the search still open.
    else if (!(await create(option.type))) return;
    close();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>, close: () => void) => {
    if (options.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const down = event.key === 'ArrowDown';
      setActive((index) => (index === null ? (down ? 0 : options.length - 1) : (index + (down ? 1 : options.length - 1)) % options.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active !== null) void go(options[active], close);
    }
  };
  const optionId = (index: number) => `${listId}-${index}`;

  let status: string | null = null;
  if (query.length > 0 && query.length < MIN) status = t.search.minChars;
  else if (creating === 'creating') status = t.entries.creating;
  else if (creating === 'failed') status = t.entries.createFailed;
  else if (loading) status = t.search.loading;
  else if (result === 'error') status = t.search.failed;
  else if (result && hits.length === 0) status = t.search.none;

  return (
    <Dialog title={t.search.title} onClosed={onClosed} returnFocus={returnFocus} className="dlg-search" testId="search-palette">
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
              aria-activedescendant={active !== null && options.length > 0 ? optionId(active) : undefined}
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
            {shownPlaces.length > 0 ? (
              <li role="presentation" className="search-group">
                {t.search.places}
              </li>
            ) : null}
            {shownPlaces.map((place, index) => (
              <li key={place.href} id={optionId(index)} role="option" aria-selected={active === index} className="search-opt" onMouseMove={() => setActive(index)} onClick={() => void go(place, close)}>
                <span className="icon-tile">
                  <Icon name={place.icon} />
                </span>
                <span className="search-t">{place.label}</span>
              </li>
            ))}
            {hits.length > 0 ? (
              <li role="presentation" className="search-group">
                {t.search.entries}
              </li>
            ) : null}
            {hits.map((hit, i) => {
              const index = shownPlaces.length + i;
              return (
                <li key={hit.id} id={optionId(index)} role="option" aria-selected={active === index} className="search-opt" onMouseMove={() => setActive(index)} onClick={() => void go(hit, close)}>
                  {hit.pictured ? <EntryThumb tenantSlug={tenantSlug} assetId={hit.thumb} /> : <span className="row-thumb search-thumb-none" aria-hidden="true" />}
                  <span className="search-t">
                    <span className="search-title">{hit.title?.trim() || t.entries.untitled}</span>
                    <span className="search-meta">
                      {[hit.typeLabel, t.entries.statuses[hit.status as keyof typeof t.entries.statuses] ?? null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </li>
              );
            })}
            {shownCreates.length > 0 ? (
              <li role="presentation" className="search-group">
                {t.search.creates}
              </li>
            ) : null}
            {shownCreates.map((type, i) => {
              const index = shownPlaces.length + hits.length + i;
              return (
                <li key={type.type} id={optionId(index)} role="option" aria-selected={active === index} className="search-opt" onMouseMove={() => setActive(index)} onClick={() => void go(type, close)}>
                  <span className="icon-tile">
                    <Icon name={type.icon} />
                  </span>
                  <span className="search-t">{type.create}</span>
                </li>
              );
            })}
          </ul>
          <p className="search-status" role="status">
            {status}
          </p>
        </>
      )}
    </Dialog>
  );
}

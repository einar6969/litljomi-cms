'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { EntryThumb } from '@/editor/EntryThumb';
import type { SearchHit } from '@/editor/search';
import { t } from '@/i18n/is';
import { Dialog } from './Dialog';
import { Icon } from './Icon';

/** A place in the editor the palette can go to without searching: a content type, the library, the trash. */
export type SearchPlace = { label: string; href: string };

type Result = { hits: SearchHit[] } | 'error';

const DEBOUNCE_MS = 200;
const MIN = 2;
// What this tab has already asked, by tenant and query: typing back over a query asks nothing again.
const asked = new Map<string, Result>();

const fold = (text: string) => text.toLocaleLowerCase('is');

/**
 * Universal search (Einar, 2026-12-18): Cmd/Ctrl+K or the sidebar's „Leita“. Loaded on first open
 * (ui/Sidebar.tsx), so no page pays for it. The places are filtered here, with nothing read; from two
 * characters the titles of the tenant's entries are searched through the `search` route, 200 ms after
 * the last keystroke, the request before aborted. A combobox over one listbox: the arrows move,
 * Enter opens, Escape closes.
 */
export default function SearchPalette({ tenantSlug, places, onClosed, returnFocus }: { tenantSlug: string; places: SearchPlace[]; onClosed: () => void; returnFocus: RefObject<HTMLElement | null> }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const query = q.trim();

  useEffect(() => {
    setResult(null);
    if (query.length < MIN) {
      setLoading(false);
      return;
    }
    const key = `${tenantSlug}\n${query}`;
    const known = asked.get(key);
    if (known) {
      setResult(known);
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
          if (next !== 'error') asked.set(key, next);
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
  const options = useMemo(() => [...shownPlaces.map((place) => place.href), ...hits.map((hit) => hit.href)], [shownPlaces, hits]);
  useEffect(() => setActive(0), [query, result]);

  const go = (href: string, close: () => void) => {
    router.push(href);
    close();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>, close: () => void) => {
    if (options.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const href = options[active];
      if (href) go(href, close);
    }
  };
  const optionId = (index: number) => `${listId}-${index}`;

  let status: string | null = null;
  if (query.length > 0 && query.length < MIN) status = t.search.minChars;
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
              aria-activedescendant={options.length > 0 ? optionId(active) : undefined}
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
              <li key={place.href} id={optionId(index)} role="option" aria-selected={active === index} className="search-opt" onMouseMove={() => setActive(index)} onClick={() => go(place.href, close)}>
                <span className="search-place" aria-hidden="true">
                  <Icon name="file" size={16} />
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
                <li key={hit.id} id={optionId(index)} role="option" aria-selected={active === index} className="search-opt" onMouseMove={() => setActive(index)} onClick={() => go(hit.href, close)}>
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
          </ul>
          <p className="search-status" role="status">
            {status}
          </p>
        </>
      )}
    </Dialog>
  );
}

'use client';

import type { ListWords } from '@litljomi/cms-schema';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { AssetCrop } from '@/editor/media/asset-view';
import type { ReferenceOption } from '@/editor/server/reference-options';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { SearchField } from '@/ui/SearchField';
import { MAX_QUERY_LENGTH } from '../../entry-list-filter';
import { useEditorTenant } from '../tenant-context';
import { fill } from './list-items';
import { hasPictures, sharedTitles } from './reference-cards';
import { useEntrySearch } from './use-entry-search';
import type { LoadedReferences } from './use-reference-options';

/** An entry's picture is cut as its card is. */
export const CARD_RATIO = 4 / 3;

type Props = {
  title: string;
  /** Where the entries go: the field, and what is being replaced. */
  sub: string;
  words: ListWords;
  /** The types an entry may be of, and what the field has read of theirs. */
  types: readonly string[];
  loaded: LoadedReferences;
  /** Entries already in the list: shown, marked, and not to be chosen again. */
  taken: readonly string[];
  /** How many may be chosen: one replaces, or fills the last place. */
  room: number;
  /** The entries chosen, in the order chosen. */
  onPick: (options: ReferenceOption[]) => void;
  onClosed: () => void;
  returnFocus: RefObject<HTMLElement | null>;
};

/**
 * A visual picker of entries, in the library picker's frame: each with its picture, title and fact, or,
 * where no entry has a picture, as a row of words; a search over all three, and the fact's own labels to narrow by. The entries are a listbox with one tab
 * stop: the arrow keys, Home and End move, Space or a click chooses, Enter confirms. With room for
 * several, they go to the list in the order chosen. What is chosen stays chosen while the search
 * changes. Where there are more entries than the field has read, the search is the server's
 * (`useEntrySearch`).
 */
export function EntryPicker({ title, sub, words, types, loaded, taken, room, onPick, onClosed, returnFocus }: Props) {
  const tenant = useEditorTenant();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [facet, setFacet] = useState('');
  const [chosen, setChosen] = useState<ReferenceOption[]>([]);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const { options, facets, truncated } = loaded;
  const { found, searching, failure, retry, more, capped } = useEntrySearch(tenant.slug, types, loaded, query, facet);
  const judged = truncated ? found : options;
  const shared = useMemo(() => sharedTitles(judged), [judged]);
  const pictured = hasPictures(judged);
  const one = room === 1;
  const picked = chosen[0];
  const isTaken = (id: string) => taken.includes(id);

  // „Sýna fleiri“ goes on from the first entry it brings: the button may be gone, and the focus with it.
  // Not once another question is asked: the focus is then where that is typed or chosen.
  const from = useRef<number | null>(null);
  useEffect(() => {
    if (from.current === null || searching || failure !== null) return;
    const index = from.current;
    from.current = null;
    if (index >= found.length) return;
    setAt(index);
    list.current?.querySelectorAll<HTMLElement>('[role="option"]')[index]?.focus();
  }, [found, searching, failure]);

  const toggle = (option: ReferenceOption) => {
    if (isTaken(option.id)) return;
    setChosen((was) => (was.some(({ id }) => id === option.id) ? was.filter(({ id }) => id !== option.id) : one ? [option] : was.length < room ? [...was, option] : was));
  };
  const confirm = (options: ReferenceOption[], close: () => void) => {
    const free = options.filter(({ id }) => !isTaken(id));
    if (free.length === 0) return;
    onPick(free);
    close();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>, close: () => void) => {
    const cards = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    const from = cards.indexOf(e.target as HTMLElement);
    const option = found[from];
    if (!option) return;
    if (e.key === ' ') {
      e.preventDefault();
      toggle(option);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      confirm(one || chosen.length === 0 ? [option] : chosen, close);
      return;
    }
    // The cards in the first row share its top: that many make a row.
    const columns = Math.max(1, cards.filter((card) => card.offsetTop === cards[0]!.offsetTop).length);
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, ArrowUp: from - columns, ArrowDown: from + columns, Home: 0, End: cards.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (to < 0 || to >= cards.length) return;
    setAt(to);
    cards[to]!.focus();
  };

  const focusable = Math.min(at, Math.max(0, found.length - 1));
  return (
    <Dialog title={title} sub={sub} shape="collection" className="dlg-picker" onClosed={onClosed} returnFocus={returnFocus} testId="entry-picker">
      {(close) => (
        <div className="picker-in">
          <div className="list-bar picker-tools">
            <SearchField
              id={searchId}
              data-autofocus="pointer"
              label={words.search}
              placeholder={words.search}
              maxLength={MAX_QUERY_LENGTH}
              value={query}
              onChange={(e) => {
                from.current = null;
                setQuery(e.target.value);
                setAt(0);
              }}
            />
            {facets.length > 0 ? (
              <select
                className="picker-facet"
                aria-label={t.editor.cards.facet}
                value={facet}
                onChange={(e) => {
                  from.current = null;
                  setFacet(e.target.value);
                  setAt(0);
                }}
              >
                <option value="">{t.editor.cards.allFacets}</option>
                {facets.map((label) => (
                  <option key={label} value={label}>
                    {label}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
          <div className="picker-main">
            <div className="picker-body">
              {failure ? (
                <Notice as="div" tone="error" role="alert">
                  <p>{failure === 'auth' ? t.editor.signedOut : t.editor.reference.loadError}</p>
                  <div className="note-acts">
                    <Button size="sm" onClick={retry}>
                      {t.editor.retry}
                    </Button>
                  </div>
                </Notice>
              ) : null}
              {truncated ? (
                <p className="help" role="status" hidden={!searching}>
                  {searching ? t.editor.reference.loading : ''}
                </p>
              ) : null}
              {/* A category is narrowed once more after the database's own limit: there may be some on a later page. */}
              <p className="help" role="note" hidden={found.length > 0 || searching || failure !== null || more !== null}>
                {words.none}
              </p>
              <ul ref={list} role="listbox" aria-label={title} aria-busy={searching || undefined} aria-multiselectable={one ? undefined : true} className="entry-grid" data-plain={pictured ? undefined : ''} onKeyDown={(e) => onKeyDown(e, close)}>
                {found.map((option, index) => {
                  const place = chosen.findIndex(({ id }) => id === option.id);
                  const out = isTaken(option.id);
                  return (
                    <li
                      key={option.id}
                      role="option"
                      aria-selected={place !== -1}
                      aria-disabled={out || undefined}
                      tabIndex={index === focusable ? 0 : -1}
                      className="picker-card entry-card"
                      onFocus={() => setAt(index)}
                      onClick={() => toggle(option)}
                      onDoubleClick={() => one && confirm([option], close)}
                    >
                      <span className="entry-picture">
                        {pictured ? <AssetCrop tenantSlug={tenant.slug} id={option.media} ratio={CARD_RATIO} /> : null}
                        {place !== -1 ? (
                          <span className="picker-mark" aria-hidden="true">
                            {one ? <Icon name="check" /> : place + 1}
                          </span>
                        ) : null}
                        {out ? <span className="entry-taken">{t.editor.cards.taken}</span> : null}
                      </span>
                      <EntryName option={option} shared={shared} withDetail lines={3} />
                    </li>
                  );
                })}
              </ul>
              {more ? (
                <Button
                  className="list-more"
                  onClick={() => {
                    from.current = found.length;
                    more();
                  }}
                >
                  {t.library.more}
                </Button>
              ) : capped ? (
                <Notice role="note">{t.entries.capped.replace('{n}', '1000')}</Notice>
              ) : null}
            </div>
          </div>
          <div className="picker-foot" data-empty={chosen.length === 0 || undefined}>
            <p className="help" aria-live="polite">
              {one ? '' : fill(t.editor.cards.chosen, { n: chosen.length, max: room })}
            </p>
            {/* Beside the button on a phone, where the chosen card may be scrolled away. */}
            {one && picked ? (
              <div className="picker-chosen">
                <span className="picker-chosen-name">{picked.title ?? t.entries.untitled}</span>
              </div>
            ) : null}
            <Button className="picker-cancel" onClick={close}>
              {t.publish.cancel}
            </Button>
            <Button variant="ink" disabled={chosen.length === 0} onClick={() => confirm(chosen, close)}>
              {words.choose}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** An entry's title, cut to so many lines, with its address when another entry has the same title, and „Óbirt“ until it is published. */
export function EntryName({ option, shared, lines, withDetail = false }: { option: ReferenceOption; shared: ReadonlySet<string>; lines: number; withDetail?: boolean }) {
  const title = option.title ?? t.entries.untitled;
  const fact = option.title !== null && shared.has(option.title) && option.slug !== null ? `/${option.slug}` : withDetail ? option.detail : null;
  return (
    <span className="entry-name">
      <span className="entry-title" style={{ WebkitLineClamp: lines }} title={title}>
        {title}
      </span>
      {fact ? <span className="entry-fact">{fact}</span> : null}
      {option.status === 'draft' ? (
        <span className="entry-draft" title={t.editor.reference.unpublished}>
          <span className="dot" aria-hidden="true" />
          {t.editor.cards.unpublished}
        </span>
      ) : null}
    </span>
  );
}

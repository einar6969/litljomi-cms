'use client';

import type { EntryIcon, EntryView } from '@litljomi/cms-schema';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Icon, type IconName } from '@/ui/Icon';
import type { ListRow } from './EntryCells';
import Link from 'next/link';
import { EntryTable, type SortHeadings } from './EntryTable';
import { useEntryPictures } from './EntryThumb';
import { EntryTiles } from './EntryTiles';
import { chosenView, rememberedView, viewCookie } from './entry-view';
import { OrderHelp, OrderStatus, useEntryMoves, type OrderFollow } from './use-entry-moves';

const VIEW: Record<EntryView, { icon: IconName; label: string }> = {
  table: { icon: 'bulletList', label: t.library.view.list },
  grid: { icon: 'grid', label: t.library.view.grid },
  cards: { icon: 'users', label: t.library.view.grid },
};

type Props = {
  rows: ListRow[];
  /** The views the module offers, the default first, and the one the page was drawn in. */
  views: readonly EntryView[];
  view: EntryView;
  /** The list's own address: where its view is remembered. */
  path: string;
  tenantSlug: string;
  /** A type ordered by hand, shown in that order: only then can an entry be moved. */
  manual: boolean;
  /** A type ordered by hand, shown in another order: the address that shows its own again. */
  ownOrderHref?: string | null;
  /** The table's headings that sort (NV-02). */
  headings?: SortHeadings;
  /** How many entries the whole list holds, shown or not, where it is known and nothing narrows it. */
  total?: number | null;
  /** A search or a status narrows the rows: a hand-ordered list then keeps its step moves and offers no jump to a numbered place. */
  filtered: boolean;
  fieldLabels: Readonly<Record<string, string>>;
  detailLabel: string | null;
  /** The cards show each picture whole (`picture: 'whole'`); the table's small ones are cut as ever. */
  whole?: boolean;
  dateLabel: string | null;
  icon: EntryIcon;
  /** The list's tabs and search, which every view shares. */
  toolbar: ReactNode;
  /** In place of the rows when there are none. */
  empty: ReactNode;
  /** Where a move's new order is followed to the site (stage 6; use-entry-moves.tsx); null where it is not. */
  follow?: OrderFollow | null;
};

/**
 * A type's entries, in the view the editor chose (decision 103): the same rows, pictures, status and
 * order in each, so changing the view asks for nothing. The choice is a cookie on the list's address
 * (entry-view.ts).
 */
export function EntryCollection({ rows, views, view: drawn, path, tenantSlug, manual, filtered, fieldLabels, detailLabel, dateLabel, icon, toolbar, empty, follow = null, ownOrderHref = null, headings, total = null, whole = false }: Props) {
  const [view, setView] = useState(drawn);
  // A page brought back by the browser's Back, or read ahead, may have been drawn in an earlier choice.
  // Where the browser keeps no cookie, the choice lasts as long as the page.
  useLayoutEffect(() => {
    const remembered = rememberedView(document.cookie);
    if (remembered !== undefined) setView(chosenView(views, remembered));
  }, [views]);
  const choose = (next: EntryView) => {
    setView(next);
    document.cookie = viewCookie(path, next, window.location.protocol === 'https:');
  };
  const pictures = useEntryPictures(tenantSlug, rows.map((row) => row.media));
  // Held here, whatever the view and for every list (a hook can't be asked for sometimes).
  const order = useEntryMoves(rows, manual ? follow : null, total);
  const moves = manual ? order : null;
  const shown = moves ? moves.order : rows;
  return (
    <>
      <div className="list-bar" data-view={view}>
        {toolbar}
        {views.length > 1 && rows.length > 0 ? (
          <span className="views" role="group" aria-label={t.entries.views}>
            {views.map((name) => (
              <button key={name} type="button" className="icbtn" aria-label={VIEW[name].label} title={VIEW[name].label} aria-pressed={view === name} onClick={() => choose(name)}>
                <Icon name={VIEW[name].icon} />
              </button>
            ))}
          </span>
        ) : null}
      </div>
      {rows.length === 0 ? (
        empty
      ) : (
        <>
          {moves ? <OrderHelp filtered={filtered} /> : null}
          {ownOrderHref ? (
            <p className="help order-help">
              {t.entries.sort.notSiteOrder}{' '}
              <Link href={ownOrderHref} scroll={false} prefetch={false}>
                {t.entries.sort.siteOrder}
              </Link>
            </p>
          ) : null}
          {view === 'table' ? (
            <EntryTable rows={shown} fieldLabels={fieldLabels} pictures={pictures} detailLabel={detailLabel} dateLabel={dateLabel} moves={moves} jumps={!filtered} headings={headings} />
          ) : (
            <EntryTiles view={view} rows={shown} pictures={pictures} whole={whole} icon={icon} moves={moves} jumps={!filtered} />
          )}
          {moves ? <OrderStatus status={moves.status} /> : null}
        </>
      )}
    </>
  );
}

'use client';

import type { EntryIcon } from '@litljomi/cms-schema';
import Link from 'next/link';
import type { RefObject } from 'react';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { LinkPending } from '@/ui/LinkPending';
import { StatusBadge } from '@/ui/StatusBadge';
import { Grip, useDragOrder, useSettle } from './drag-order';
import type { ListRow } from './EntryCells';
import { EntryPicture, type Pictures } from './EntryThumb';
import { entryRowId } from './entry-url';
import { initialsOf } from './initials';
import { useOrderJump } from './OrderJump';
import type { EntryMoves } from './use-entry-moves';

const o = t.entries.order;

type Props = {
  /** Image cards, or compact cards for entries known by name. */
  view: 'grid' | 'cards';
  rows: ListRow[];
  pictures: Pictures;
  /** Each picture whole, on white (`picture: 'whole'`), not cut to its box. */
  whole?: boolean;
  /** Stands where an image card has no picture. */
  icon: EntryIcon;
  /** For a type ordered by hand: the handle and the two buttons on each card. */
  moves: EntryMoves | null;
  /** „Færa fremst“ and „Færa í sæti…“ are offered: the whole list in its own order, with nothing narrowing it. */
  jumps?: boolean;
};

/**
 * A list as cards. The whole card opens its entry. For a type ordered by hand a card has a handle and
 * a button each way, always in view; a mouse may also drag the card itself (drag-order). What a move
 * does is `useEntryMoves`'s, as in the table. Where the list is whole (`jumps`), a menu after the
 * buttons moves the entry to the front or to a numbered place (`OrderJump.tsx`).
 */
export function EntryTiles({ view, rows, pictures, whole = false, icon, moves, jumps = false }: Props) {
  const shown = { view, rows, pictures, whole, icon };
  return moves ? <Ordered {...shown} moves={moves} jumps={jumps} /> : <Plain {...shown} />;
}

function Plain({ view, rows, pictures, whole, icon }: Omit<Props, 'moves' | 'jumps'>) {
  return (
    <ul className={`tiles tiles-${view}`}>
      {rows.map((row) => (
        <li key={row.id} id={entryRowId(row.id)} data-entry-row={row.id}>
          <Tile view={view} row={row} pictures={pictures} whole={whole} icon={icon} />
        </li>
      ))}
    </ul>
  );
}

function Ordered({ view, rows, pictures, whole, icon, moves, jumps = false }: Props & { moves: EntryMoves }) {
  const root = moves.root as RefObject<HTMLOListElement | null>;
  const jump = useOrderJump(moves, rows, jumps, true);
  const drag = useDragOrder({ root, axis: 'auto', onMove: moves.shift });
  useSettle(root, rows.map((row) => row.id).join());
  // A drag begins only where its end could be saved.
  const guarded = moves.ready ? drag : { ...drag, start: () => undefined };
  return (
    <>
      <ol ref={root} className={jump.offered ? `tiles tiles-${view} jumps` : `tiles tiles-${view}`} aria-describedby="entry-order-help">
        {rows.map((row, index) => {
          const name = row.title ?? t.entries.untitled;
          const way = (s: string) => s.replace('{title}', name);
          return (
            <li key={row.id} id={entryRowId(row.id)} data-entry-row={row.id} data-item-key={row.id} data-dragging={drag.dragging === row.id ? '' : undefined} onPointerDown={(e) => guarded.start(e, index)}>
              <Tile view={view} row={row} pictures={pictures} whole={whole} icon={icon} justDragged={drag.justDragged} />
              {/* A press on the tools is not a drag of the card. */}
              <span className="tile-tools" onPointerDown={(e) => e.stopPropagation()}>
                <span className="tile-n num" aria-hidden="true">
                  {index + 1}
                </span>
                <Grip name={`„${name}“`} index={index} drag={guarded} move={moves.shift} disabled={moves.disabled} />
                <button type="button" className="icbtn" aria-label={way(o.moveForward)} disabled={moves.disabled || index === 0} onClick={() => moves.step(index, -1)}>
                  <Icon name="chevronLeft" />
                </button>
                <button type="button" className="icbtn" aria-label={way(o.moveBack)} disabled={moves.disabled || index === rows.length - 1} onClick={() => moves.step(index, 1)}>
                  <Icon name="chevronRight" />
                </button>
                {jump.menu(row, index)}
              </span>
            </li>
          );
        })}
      </ol>
      {drag.layer}
      {jump.dialog}
    </>
  );
}

function Tile({ view, row, pictures, whole = false, icon, justDragged }: { view: 'grid' | 'cards'; row: ListRow; pictures: Pictures; whole?: boolean; icon: EntryIcon; justDragged?: () => boolean }) {
  // An image card says its status only when there is something to say; a compact card always has room.
  const plain = view === 'grid' && row.tone === 'ok';
  const status = <StatusBadge tone={row.tone}>{row.statusLabel}</StatusBadge>;
  const fact = row.date ? (
    <time className="num" dateTime={row.date.iso}>
      {row.date.text}
    </time>
  ) : (
    row.detail
  );
  return (
    <Link
      href={row.href}
      prefetch={false}
      className="tile-a"
      draggable={false}
      // The click a drag ends with opens nothing.
      onClick={(e) => {
        if (justDragged?.()) e.preventDefault();
      }}
    >
      <span className="tile-p" data-drag-picture="">
        <EntryPicture pictures={pictures} assetId={row.media ?? null} whole={whole} className={whole && pictures.of(row.media) ? 'tile-pic tile-whole' : 'tile-pic'}>
          {view === 'cards' ? <span className="tile-ini">{initialsOf(row.title)}</span> : <Icon name={icon} size={20} />}
        </EntryPicture>
        {view === 'grid' && !plain ? status : null}
      </span>
      <span className="tile-t">
        <span className={row.title ? 'tile-name' : 'tile-name text-muted'}>
          {row.title ?? t.entries.untitled}
          {row.mark}
          <LinkPending />
        </span>
        {fact ? <span className="tile-fact">{fact}</span> : null}
        {view === 'cards' ? (
          <span className="tile-state">
            {status}
            <time className="num" dateTime={row.updatedAt}>
              {row.updatedText}
            </time>
          </span>
        ) : null}
        {plain ? <span className="sr-only">{row.statusLabel}</span> : null}
      </span>
    </Link>
  );
}

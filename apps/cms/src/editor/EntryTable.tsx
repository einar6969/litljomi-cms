'use client';

import Link from 'next/link';
import { useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { dropPlace, type Place } from './entry-order';
import { entryRowId } from './entry-url';
import { EntryCells, type ListRow } from './EntryCells';
import type { Pictures } from './EntryThumb';
import { useOrderJump, type OrderJump } from './OrderJump';
import type { SortKey } from './entry-list-filter';
import type { EntryMoves } from './use-entry-moves';

type Drag = { id: string; over: { id: string; place: Place } | null };

/** How close to the window's top or bottom edge a drag scrolls the page, and by how much per move. */
const EDGE_PX = 48;
const SCROLL_PX = 24;

const o = t.entries.order;
const named = (s: string, row: ListRow) => s.replace('{title}', row.title ?? t.entries.untitled);

/** A column's heading as a way to put the list in its order: where it leads, and the order in force if it is this column's. */
export type SortHeading = { href: string; sorted: 'ascending' | 'descending' | null };
export type SortHeadings = Partial<Record<SortKey, SortHeading>>;

type Props = {
  rows: ListRow[];
  fieldLabels: Readonly<Record<string, string>>;
  pictures: Pictures;
  /** The heading of the type's contextual column (`preview.detail`'s label), or null for none. */
  detailLabel: string | null;
  /** The heading of the type's own date, or null for a type not ordered by one. */
  dateLabel: string | null;
  /** For a type ordered by hand: the order column. */
  moves: EntryMoves | null;
  /** „Færa efst“ and „Færa í sæti…“ are offered: the whole list in its own order, with nothing narrowing it. */
  jumps?: boolean;
  /** The headings that sort (NV-02). Without them a heading is only its name. */
  headings?: SortHeadings;
};

/**
 * A list as a table. For a type ordered by hand each row has a handle (drag it with a mouse, a pen or
 * a finger, or press its up and down arrow keys) and move-up and move-down buttons, 44 px each at every
 * width; what a move does is `useEntryMoves`'s. The controls are disabled until the page is hydrated.
 * Where the list is whole (`jumps`), a menu after them moves the entry to the top or to a numbered
 * place (`OrderJump.tsx`).
 */
export function EntryTable({ rows, fieldLabels, pictures, detailLabel, dateLabel, moves, jumps = false, headings = {} }: Props) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const jump = useOrderJump(moves, rows, jumps);

  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    moves?.step(index, e.key === 'ArrowUp' ? -1 : 1);
  };

  // Dragging uses pointer events on the handle, so it works with a mouse, a pen and a finger alike
  // (the handle has touch-action: none). The row under the pointer and which half of it decide the
  // drop; near the window's edge the page scrolls.
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>, id: string) => {
    if (!moves?.ready || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ id, over: null });
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (drag === null) return;
    if (e.clientY < EDGE_PX) window.scrollBy(0, -SCROLL_PX);
    else if (e.clientY > window.innerHeight - EDGE_PX) window.scrollBy(0, SCROLL_PX);
    const row = document.elementFromPoint?.(e.clientX, e.clientY)?.closest<HTMLElement>('[data-entry-row]');
    const id = row?.dataset.entryRow;
    if (!row || !id || id === drag.id) {
      if (drag.over !== null) setDrag({ id: drag.id, over: null });
      return;
    }
    const rect = row.getBoundingClientRect();
    const place = dropPlace(rect.top, rect.height, e.clientY);
    if (drag.over?.id !== id || drag.over.place !== place) setDrag({ id: drag.id, over: { id, place } });
  };
  const onPointerUp = () => {
    const done = drag;
    setDrag(null);
    if (done?.over) void moves?.save({ entryId: done.id, targetId: done.over.id, place: done.over.place });
  };

  const orderTools = (row: ListRow, index: number, { step, disabled }: EntryMoves, more: OrderJump['menu']) => (
    <td role="cell" className="c-order">
      <span className="order-tools">
        <button
          type="button"
          data-handle=""
          className="icbtn drag-handle"
          aria-label={named(o.handle, row)}
          disabled={disabled}
          onKeyDown={(e) => onHandleKey(e, index)}
          onPointerDown={(e) => onPointerDown(e, row.id)}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setDrag(null)}
        >
          <Icon name="grip" />
        </button>
        {index > 0 ? (
          <button type="button" className="icbtn" aria-label={named(o.moveUp, row)} disabled={disabled} onClick={() => step(index, -1)}>
            <Icon name="chevronUp" />
          </button>
        ) : (
          <span className="icbtn" aria-hidden="true" />
        )}
        {index < rows.length - 1 ? (
          <button type="button" className="icbtn" aria-label={named(o.moveDown, row)} disabled={disabled} onClick={() => step(index, 1)}>
            <Icon name="chevronDown" />
          </button>
        ) : (
          <span className="icbtn" aria-hidden="true" />
        )}
        {more(row, index)}
      </span>
    </td>
  );

  return (
    <div className="card tbl-w">
      {/* Below 768 px the table is restyled as stacked rows (app/styles). Some screen readers
          drop a table's semantics once it is no longer display:table, so the roles are stated. */}
      <table ref={moves?.root as RefObject<HTMLTableElement | null> | undefined} role="table" className={moves ? (jump.offered ? 'tbl entry-table ordered jumps' : 'tbl entry-table ordered') : 'tbl entry-table'} aria-describedby={moves ? 'entry-order-help' : undefined}>
        <thead role="rowgroup">
          <tr role="row">
            {moves ? (
              <th role="columnheader" className="w-order">
                {o.column}
              </th>
            ) : null}
            <Heading name={t.entries.title} sort={headings.title} />
            {detailLabel ? (
              <Heading name={detailLabel} sort={headings.detail} className="w-detail" />
            ) : null}
            {dateLabel ? (
              <Heading name={dateLabel} sort={headings.date} className="w-date" />
            ) : null}
            <Heading name={t.entries.status} sort={headings.status} className="w-status" />
            <Heading name={t.entries.updated} sort={headings.updated} className="w-time" />
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row, index) => (
            <tr
              key={row.id}
              id={entryRowId(row.id)}
              role="row"
              data-entry-row={row.id}
              data-drop={drag?.over?.id === row.id ? drag.over.place : undefined}
              className={drag?.id === row.id ? 'opacity-50' : undefined}
            >
              {moves ? orderTools(row, index, moves, jump.menu) : null}
              <EntryCells row={row} withDate={dateLabel !== null} withDetail={detailLabel !== null} fieldLabels={fieldLabels} pictures={pictures} />
            </tr>
          ))}
        </tbody>
      </table>
      {jump.dialog}
    </div>
  );
}

/**
 * A column's heading: a link that puts the list in the column's order, and turns it when it is in that
 * order already. A link, so it works before the page's JavaScript has loaded. Below 768 px the headings
 * are for a screen reader only and the link is hidden (app/styles), so the name is the cell's own.
 */
function Heading({ name, sort, className }: { name: string; sort?: SortHeading; className?: string }) {
  if (!sort)
    return (
      <th role="columnheader" className={className}>
        {name}
      </th>
    );
  return (
    <th role="columnheader" className={className} aria-label={name} aria-sort={sort.sorted ?? undefined}>
      <Link href={sort.href} scroll={false} prefetch={false} className="th-sort">
        {name}
        <Icon name={sort.sorted === 'descending' ? 'chevronDown' : 'chevronUp'} />
      </Link>
    </th>
  );
}

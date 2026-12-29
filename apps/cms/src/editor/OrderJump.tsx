'use client';

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { describedByOf, Field } from '@/ui/Field';
import { Menu, MenuItem } from '@/ui/Menu';
import { parsePlace } from './entry-order';
import type { ListRow } from './EntryCells';
import type { EntryMoves, MoveResult } from './use-entry-moves';

const o = t.entries.order;
const fill = (s: string, values: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole));

export type OrderJump = {
  /** The jumps are offered: every row has the menu. */
  offered: boolean;
  /** A row's menu, after its move buttons; null where the jumps are not offered. */
  menu: (row: ListRow, index: number) => ReactNode;
  /** The dialog that asks for the place, while it is open. */
  dialog: ReactNode;
};

/**
 * „Færa efst“ and „Færa í sæti…“ for a hand-ordered list (NV-01): a menu on every row or card, beside
 * its handle and its two buttons and as permanent as they are, with the two jumps. Each is one move
 * (`use-entry-moves.tsx`), saved at once and said in the list's status line like any other.
 *
 * `offered`: only in the whole list in its own order. Under a search or a status the rows' numbers are
 * not the places the site gives them, so a jump "to the top" or "to place 3" would not mean what it
 * says; the list then keeps its step moves, which are relative to the rows shown.
 *
 * „Færa í sæti…“ asks for the number in a small dialog: a whole number from 1 to the rows shown. The
 * dialog stays, locked, until the move has answered; a failure is said inside it and the list is put
 * back, and a saved move closes it, with the focus on the entry's menu in its new place. `front`: on
 * cards the first place is „fremst“, as their buttons say „framar“ and „aftar“.
 */
export function useOrderJump(moves: EntryMoves | null, rows: readonly ListRow[], offered: boolean, front = false): OrderJump {
  // The entry asked about, and which asking it is: a dialog closes after its exit has run, so one
  // that is still leaving must not clear the request that was made meanwhile (the keyboard is that fast).
  const [ask, setAsk] = useState<{ id: string; n: number } | null>(null);
  const asking = ask?.id ?? null;
  if (moves === null || !offered || rows.length < 2) return { offered: false, menu: () => null, dialog: null };
  const nameOf = (row: ListRow) => row.title ?? t.entries.untitled;
  const at = asking === null ? -1 : rows.findIndex((row) => row.id === asking);
  const asked = at === -1 ? null : rows[at]!;
  // The menu that opened the dialog, wherever its row stands when the dialog closes.
  const trigger = {
    get current() {
      return asking === null ? null : (moves.root.current?.querySelector<HTMLElement>(`[data-entry-row="${asking}"] [data-order-more]`) ?? null);
    },
  };
  return {
    offered: true,
    menu: (row, index) => (
      <Menu label={fill(o.more, { title: nameOf(row) })} triggerClassName="icbtn order-more" triggerProps={{ 'data-order-more': '' }} disabled={moves.disabled}>
        <MenuItem icon="chevronUp" disabled={index === 0} onSelect={() => moves.toTop(index)}>
          {front ? o.toFront : o.toTop}
        </MenuItem>
        <MenuItem icon="reorder" onSelect={() => setAsk((was) => ({ id: row.id, n: (was?.n ?? 0) + 1 }))}>
          {o.toPlace}
        </MenuItem>
      </Menu>
    ),
    dialog: asked ? (
      <Dialog key={ask!.n} title={o.placeTitle} sub={`„${nameOf(asked)}“`} icon={{ name: 'reorder' }} onClosed={((n) => () => setAsk((now) => (now?.n === n ? null : now)))(ask!.n)} returnFocus={trigger} testId="order-place-dialog">
        {(close, lock) => <PlaceForm current={at + 1} count={rows.length} ready={moves.ready} move={(place) => moves.toPlace(at, place)} close={close} lock={lock} />}
      </Dialog>
    ) : null,
  };
}

type FormProps = {
  /** The entry's place now, counted from 1, and how many places the list has. */
  current: number;
  count: number;
  /** A move can begin (no other is being saved). */
  ready: boolean;
  move: (place: number) => Promise<MoveResult>;
  close: () => void;
  lock: (locked: boolean) => void;
};

function PlaceForm({ current, count, ready, move, close, lock }: FormProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The place the dialog opened with: the list behind it moves as the move is saved.
  const [from] = useState(current);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    const place = parsePlace(text, count);
    if (place === null) return setError(fill(o.placeInvalid, { total: count }));
    if (place === from) return setError(fill(o.placeSame, { n: place }));
    setError(null);
    setBusy(true);
    lock(true);
    let result: MoveResult;
    try {
      result = await move(place);
    } catch {
      result = 'failed';
    }
    lock(false);
    setBusy(false);
    if (result === 'moved') close();
    else setError(o.failed);
  };

  const help = fill(o.placeHelp, { n: from, total: count });
  return (
    <form className="dlg-ask" noValidate onSubmit={(e) => void submit(e)}>
      <Field label={o.placeLabel} htmlFor={id} help={help} error={error}>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          className="num order-place"
          value={text}
          aria-invalid={error !== null || undefined}
          aria-describedby={describedByOf(id, { help, error })}
          data-autofocus=""
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
        />
      </Field>
      <div className="dlg-acts">
        <Button disabled={busy} onClick={close}>
          {t.trash.cancel}
        </Button>
        <Button type="submit" variant="ink" disabled={busy || !ready}>
          {busy ? o.placeMoving : o.placeMove}
        </Button>
      </div>
    </form>
  );
}

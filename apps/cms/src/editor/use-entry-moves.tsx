'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { moveEntryAction } from '@/app/(editor)/t/[tenant]/order-actions';
import { t } from '@/i18n/is';
import { Notice } from '@/ui/Notice';
import { useHydrated } from '@/ui/useHydrated';
import { applyMove, isNoMove, shiftMove, stepMove, type Move } from './entry-order';
import type { ListRow } from './EntryCells';

const o = t.entries.order;

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'moved'; text: string } | { kind: 'failed' };

export type EntryMoves = {
  /** The rows in the order they now have. */
  order: ListRow[];
  /** The element that holds the rows, each marked `data-entry-row`, its handle `data-handle`. */
  root: RefObject<HTMLElement | null>;
  /** A move can begin: the page is hydrated and no other is being saved. */
  ready: boolean;
  /** True until the page is hydrated. While a move is saved the controls stay focusable, and wait. */
  disabled: boolean;
  save: (move: Move) => Promise<void>;
  /** One place towards the first (-1) or the last (1). */
  step: (index: number, delta: -1 | 1) => void;
  /** From one place to another, as a drag ends. */
  shift: (from: number, to: number) => void;
  status: Status;
};

/**
 * The order of a manually ordered type's list (A12; spec §5.1), whichever view shows it. A move is
 * saved at once through `moveEntryAction`: the entry moves before the answer, the focus stays on its
 * handle, and the status line says where it now is; a refused or failed move puts the list back and
 * says so. One move at a time: one asked for while another is being saved is ignored. In a filtered
 * list, a move is relative to the entries shown (`entry-order.ts`).
 */
export function useEntryMoves(rows: ListRow[]): EntryMoves {
  const hydrated = useHydrated();
  const [source, setSource] = useState(rows);
  const [order, setOrder] = useState(rows);
  // A new list from the server (another search, a reload) replaces the one shown.
  if (rows !== source) {
    setSource(rows);
    setOrder(rows);
  }
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [focusId, setFocusId] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    if (focusId === null) return;
    setFocusId(null);
    root.current?.querySelector<HTMLElement>(`[data-entry-row="${focusId}"] [data-handle]`)?.focus();
  }, [focusId]);

  const save = async (move: Move) => {
    const ids = order.map((r) => r.id);
    if (busy || isNoMove(ids, move)) return;
    const before = order;
    const byId = new Map(order.map((r) => [r.id, r]));
    const next = applyMove(ids, move).map((id) => byId.get(id)!);
    setOrder(next);
    setBusy(true);
    setStatus({ kind: 'saving' });
    // The entry's node moves in the list, which can drop its focus: put it back on the handle.
    setFocusId(move.entryId);
    let ok = false;
    try {
      ok = (await moveEntryAction(move.entryId, move.targetId, move.place)).ok;
    } catch {
      ok = false;
    }
    setBusy(false);
    if (ok) {
      const n = next.findIndex((r) => r.id === move.entryId) + 1;
      const title = byId.get(move.entryId)!.title ?? t.entries.untitled;
      setStatus({ kind: 'moved', text: o.moved.replace('{title}', title).replace('{n}', String(n)).replace('{total}', String(next.length)) });
    } else {
      setOrder(before);
      setStatus({ kind: 'failed' });
      setFocusId(move.entryId);
    }
  };
  const ids = order.map((r) => r.id);
  const asked = (move: Move | null) => {
    if (move) void save(move);
  };
  return {
    order,
    root,
    ready: hydrated && !busy,
    disabled: !hydrated,
    save,
    step: (index, delta) => asked(stepMove(ids, index, delta)),
    shift: (from, to) => asked(shiftMove(ids, from, to)),
    status,
  };
}

/** What the list's order is and how it is changed, above it in every view. */
export function OrderHelp({ filtered }: { filtered: boolean }) {
  return (
    <p className="help order-help" id="entry-order-help">
      {o.help}
      {filtered ? ` ${o.filtered}` : null}
    </p>
  );
}

/** The result of the last move, in words: where the entry now is, or that it failed. */
export function OrderStatus({ status }: { status: Status }) {
  return (
    <>
      <p role="status" className="help" data-testid="order-status">
        {status.kind === 'saving' ? o.saving : status.kind === 'moved' ? status.text : ''}
      </p>
      {status.kind === 'failed' ? (
        <Notice tone="error" role="alert">
          {o.failed}
        </Notice>
      ) : null}
    </>
  );
}

'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { moveEntryAction } from '@/app/(editor)/t/[tenant]/order-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { useHydrated } from '@/ui/useHydrated';
import { readOrderPublication } from './media/publication-reads';
import { orderStep, type OrderRow, type OrderStep } from './media/publication-state';
import { usePolled } from './media/use-polled';
import { applyMove, isNoMove, shiftMove, stepMove, type Move } from './entry-order';
import type { ListRow } from './EntryCells';

const o = t.entries.order;

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'moved'; text: string; step?: OrderStep } | { kind: 'failed' };

/**
 * Where a type's new order is followed to the site (stage 6): the tenant, for the read of
 * `api.type_order_publication`, and the type. Given only where the tenant's automatic releases are on
 * and the module declares a page the order is proven on (`ordered`): without that page nothing ever
 * proves an order, and the line says only where the entry now is, as before.
 */
export type OrderFollow = { tenantId: string; type: string };

const NO_READ: { run: number; row: OrderRow | undefined } = { run: 0, row: undefined };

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
export function useEntryMoves(rows: ListRow[], follow: OrderFollow | null = null): EntryMoves {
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
  // Each move of a published entry that is followed starts a run of reads; a read belongs to its run.
  const [run, setRun] = useState(0);
  const [followed, setFollowed] = useState(false);
  // The step last shown, so a read that no longer counts the move as recent claims nothing new.
  const lastStep = useRef<OrderStep>(null);
  const { value: read } = usePolled<{ run: number; row: OrderRow | undefined }>(
    async () => ({ run, row: await readOrderPublication(createBrowserEditorClient(), follow!.tenantId, follow!.type) }),
    {
      run,
      initial: NO_READ,
      pace: (value) => {
        if (!followed || follow === null) return false;
        const step = value.run === run ? orderStep(value.row, lastStep.current) : 'pending';
        return step === 'pending' ? 'soon' : step === 'late' ? 'seldom' : false;
      },
    },
  );
  const step: OrderStep = followed && follow !== null ? (read.run === run ? orderStep(read.row, lastStep.current) : 'pending') : null;
  lastStep.current = step;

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
    setFollowed(false);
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
      const moved = byId.get(move.entryId)!;
      const title = moved.title ?? t.entries.untitled;
      setStatus({ kind: 'moved', text: o.moved.replace('{title}', title).replace('{n}', String(n)).replace('{total}', String(next.length)) });
      // Only a published entry's move changes the order the site shows (and raises its version).
      const follows = follow !== null && moved.published === true;
      setFollowed(follows);
      if (follows) setRun((r) => r + 1);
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
    status: status.kind === 'moved' && step !== null ? { ...status, step } : status,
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

/**
 * The result of the last move, in words: where the entry now is, or that it failed. Where the new order
 * is followed to the site (stage 6), the line goes on: „… · Á leið á vefinn…“, then „Nýja röðin er komin
 * á vefinn.“, or, five minutes after the move, that it has not been seen there yet.
 */
export function OrderStatus({ status }: { status: Status }) {
  const step = status.kind === 'moved' ? status.step : undefined;
  return (
    <>
      <p role="status" className={step ? `help order-status pub-line pub-${step}` : 'help'} data-testid="order-status">
        {status.kind === 'saving' ? (
          o.saving
        ) : status.kind !== 'moved' ? (
          ''
        ) : step === 'pending' ? (
          <>
            <span className="pub-step">{status.text}</span>
            <span className="pub-sep" aria-hidden="true">
              ·
            </span>
            <span className="pub-step">
              <span className="spin" aria-hidden="true" />
              {t.library.publication.onTheWay}
            </span>
          </>
        ) : step === 'arrived' ? (
          <span className="pub-step">
            <Icon name="check" />
            {o.arrived}
          </span>
        ) : step === 'late' ? (
          <span className="pub-step">
            <Icon name="warning" />
            {o.notSeen}
          </span>
        ) : step === 'final' ? (
          <span className="pub-step">
            <Icon name="warning" />
            {o.notSeenFinal}
          </span>
        ) : (
          status.text
        )}
      </p>
      {status.kind === 'failed' ? (
        <Notice tone="error" role="alert">
          {o.failed}
        </Notice>
      ) : null}
    </>
  );
}

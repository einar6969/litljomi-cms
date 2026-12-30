'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { moveEntryAction } from '@/app/(editor)/t/[tenant]/order-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { HelpLink } from '@/ui/HelpLink';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { useHydrated } from '@/ui/useHydrated';
import { readOrderPublication } from './media/publication-reads';
import { orderStep, type OrderRow, type OrderStep } from './media/publication-state';
import { usePolled } from './media/use-polled';
import { applyMove, isNoMove, placeMove, shiftMove, stepMove, topMove, type Move } from './entry-order';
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

/** How a move asked for went: saved, refused or failed (the list is put back), or not begun (another is being saved, or it changes nothing). */
export type MoveResult = 'moved' | 'failed' | 'ignored';

/** How long the row of an entry that jumped stays marked (app/styles, `hub-return`, the mark of the row one comes back to). */
const MARK_MS = 1400;

export type EntryMoves = {
  /** The rows in the order they now have. */
  order: ListRow[];
  /** The element that holds the rows, each marked `data-entry-row`, its handle `data-handle`. */
  root: RefObject<HTMLElement | null>;
  /** A move can begin: the page is hydrated and no other is being saved. */
  ready: boolean;
  /** True until the page is hydrated. While a move is saved the controls stay focusable, and wait. */
  disabled: boolean;
  save: (move: Move) => Promise<MoveResult>;
  /** One place towards the first (-1) or the last (1). */
  step: (index: number, delta: -1 | 1) => void;
  /** From one place to another, as a drag ends. */
  shift: (from: number, to: number) => void;
  /** To the top in one move („Færa efst“). Its row is marked once the move is saved. */
  toTop: (index: number) => void;
  /** To a numbered place, counted from 1, in one move („Færa í sæti…“); answers how it went, for the dialog that asked. */
  toPlace: (index: number, place: number) => Promise<MoveResult>;
  status: Status;
};

/**
 * The order of a manually ordered type's list (A12; spec §5.1), whichever view shows it. A move is
 * saved at once through `moveEntryAction`: the entry moves before the answer, the focus stays on its
 * handle, and the status line says where it now is; a refused or failed move puts the list back and
 * says so. One move at a time: one asked for while another is being saved is ignored. In a filtered
 * list, a move is relative to the entries shown (`entry-order.ts`).
 *
 * A jump (`toTop`, `toPlace`) is one such move, relative to the entry that stands where it lands. It
 * can take the entry out of sight, so once it is saved its row is marked briefly, as the row one
 * comes back to is; the view scrolls to it with the focus.
 *
 * `total`: how many entries the whole list holds, for the line's „í sæti n af total“ where only the
 * first of them are shown.
 */
export function useEntryMoves(rows: ListRow[], follow: OrderFollow | null = null, total: number | null = null): EntryMoves {
  const hydrated = useHydrated();
  const [source, setSource] = useState(rows);
  const [order, setOrder] = useState(rows);
  const [busy, setBusy] = useState(false);
  // An entry was moved since the rows shown came: rows that come next can have been read before the move (a kept
  // page being read again, KeptPage), so what the editor sees stands, and the list is read once more after it.
  const [moved, setMoved] = useState(false);
  const [again, setAgain] = useState(false);
  // A new list from the server (another search, a reload) replaces the one shown.
  if (rows !== source) {
    setSource(rows);
    const place = new Map(order.map((r, i) => [r.id, i]));
    setOrder((moved || busy) && rows.length === order.length && rows.every((r) => place.has(r.id)) ? [...rows].sort((a, b) => place.get(a.id)! - place.get(b.id)!) : rows);
    if (moved) {
      setMoved(false);
      setAgain(true);
    }
  }
  const router = useRouter();
  useEffect(() => {
    if (!again || busy) return;
    setAgain(false);
    router.refresh();
  }, [again, busy, router]);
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

  // The row of an entry that jumped, marked while `MARK_MS` runs. Set on the node, as the return mark is.
  const [marked, setMarked] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (marked === null) return;
    const row = root.current?.querySelector<HTMLElement>(`[data-entry-row="${marked.id}"]`);
    if (!row) return;
    row.setAttribute('data-return', '');
    const done = setTimeout(() => row.removeAttribute('data-return'), MARK_MS);
    return () => {
      clearTimeout(done);
      row.removeAttribute('data-return');
    };
  }, [marked]);

  const save = async (move: Move, jump = false): Promise<MoveResult> => {
    const ids = order.map((r) => r.id);
    if (busy || isNoMove(ids, move)) return 'ignored';
    const before = order;
    const byId = new Map(order.map((r) => [r.id, r]));
    const next = applyMove(ids, move).map((id) => byId.get(id)!);
    setOrder(next);
    setMoved(true);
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
      setStatus({ kind: 'moved', text: o.moved.replace('{title}', title).replace('{n}', String(n)).replace('{total}', String(Math.max(total ?? 0, next.length))) });
      // Only a published entry's move changes the order the site shows (and raises its version).
      const follows = follow !== null && moved.published === true;
      setFollowed(follows);
      if (follows) setRun((r) => r + 1);
      if (jump) setMarked((m) => ({ id: move.entryId, n: (m?.n ?? 0) + 1 }));
      return 'moved';
    }
    setOrder(before);
    setStatus({ kind: 'failed' });
    setFocusId(move.entryId);
    return 'failed';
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
    save: (move) => save(move),
    step: (index, delta) => asked(stepMove(ids, index, delta)),
    shift: (from, to) => asked(shiftMove(ids, from, to)),
    toTop: (index) => {
      const move = topMove(ids, index);
      if (move) void save(move, true);
    },
    toPlace: async (index, place) => {
      const move = placeMove(ids, index, place);
      return move ? save(move, true) : 'ignored';
    },
    status: status.kind === 'moved' && step !== null ? { ...status, step } : status,
  };
}

/** What the list's order is and how it is changed, above it in every view. */
export function OrderHelp({ filtered }: { filtered: boolean }) {
  return (
    <p className="help order-help">
      {/* What the list is described by: the sentences, without the link after them. */}
      <span id="entry-order-help">
        {o.help}
        {filtered ? ` ${o.filtered}` : null}
      </span>{' '}
      <HelpLink topic="ordering" />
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

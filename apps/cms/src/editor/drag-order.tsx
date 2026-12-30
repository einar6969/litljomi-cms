'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { fill } from './form/lists/list-items';
import { useLocked } from './form/locked';

/** How far the pointer moves before a press is a drag, so a click on a card stays a click. */
const THRESHOLD = 5;
/** How near the window's edge a drag scrolls the page. */
const EDGE = 72;

type Mark = { left: number; top: number; width: number; height: number };
type Start = (e: ReactPointerEvent<HTMLElement>, index: number, options?: { handle?: boolean }) => void;

export type DragOrder = {
  /** The `_key` of the item being dragged. */
  dragging: string | null;
  start: Start;
  /** True for the click a drag ends with: the card under it is not opened. */
  justDragged: () => boolean;
  /** The picture that follows the pointer and the line that shows where it will land. */
  layer: ReactNode;
};

/** Whether the items stand in one column, so that the pointer's height decides, not its side. */
export const inOneColumn = (rects: readonly Pick<DOMRect, 'left'>[]): boolean => rects.every((r) => Math.abs(r.left - rects[0]!.left) < 1);

/** The list's own items, in order: not the items of a list inside one of them. */
const itemsIn = (root: HTMLElement | null): HTMLElement[] => [...(root?.querySelectorAll<HTMLElement>(':scope > [data-item-key]') ?? [])];

/**
 * Reordering by dragging, with pointer events. The item stays where it is and dims; its picture
 * (`data-drag-picture`) follows the pointer, and a line shows where it will land. Nothing on the page moves until it is dropped, and Escape leaves the order as it
 * was. A mouse may drag the whole card; a finger, which scrolls the page, and a pen only the handle.
 * Nothing is dragged in a form that is locked.
 * `axis`: how the items stand; `auto` looks, for a grid that is one column where it is narrow.
 */
export function useDragOrder({ root, axis, onMove }: { root: RefObject<HTMLElement | null>; axis: 'grid' | 'list' | 'auto'; onMove: (from: number, to: number) => void }): DragOrder {
  const [dragging, setDragging] = useState<string | null>(null);
  const [mark, setMark] = useState<Mark | null>(null);
  const picture = useRef<HTMLDivElement>(null);
  const ended = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  const locked = useLocked();
  const move = useRef(onMove);
  move.current = onMove;
  useEffect(() => () => stop.current?.(), []);

  /** The gap nearest the pointer, as the index an item put there would stand at, and its line. */
  const landing = useCallback(
    (x: number, y: number): { index: number; mark: Mark } | null => {
      const rects = itemsIn(root.current).map((el) => el.getBoundingClientRect());
      const box = root.current?.getBoundingClientRect();
      if (rects.length === 0 || !box || x < box.left - EDGE || x > box.right + EDGE || y < box.top - EDGE || y > box.bottom + EDGE) return null;
      const away = (r: DOMRect) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      const near = rects.reduce((best, r, i) => (away(r) < away(rects[best]!) ? i : best), 0);
      const r = rects[near]!;
      const stacked = axis === 'list' || (axis === 'auto' && inOneColumn(rects));
      const after = stacked ? y > r.top + r.height / 2 : x > r.left + r.width / 2;
      // The line stands in the middle of the space the stylesheet leaves between items.
      const space = getComputedStyle(root.current!);
      const half = (parseFloat(stacked ? space.rowGap : space.columnGap) || 0) / 2;
      return {
        index: near + (after ? 1 : 0),
        mark:
          stacked
            ? { left: r.left, top: (after ? r.bottom + half : r.top - half) - 1, width: r.width, height: 2 }
            : { left: (after ? r.right + half : r.left - half) - 1, top: r.top, width: 2, height: r.height },
      };
    },
    [root, axis],
  );

  const start = useCallback<Start>(
    (e, index, options) => {
      if (locked || e.button !== 0 || (!options?.handle && e.pointerType !== 'mouse')) return;
      const item = itemsIn(root.current)[index];
      if (!item) return;
      stop.current?.();
      const pointer = e.pointerId;
      const from = { x: e.clientX, y: e.clientY };
      let at = from;
      let moving = false;
      let target: number | null = null;
      let frame = 0;
      const follow = () => {
        const found = landing(at.x, at.y);
        target = found?.index ?? null;
        setMark(found?.mark ?? null);
        if (picture.current) picture.current.style.transform = `translate(${at.x + 10}px, ${at.y + 10}px)`;
      };
      const scroll = () => {
        const by = at.y < EDGE ? (at.y - EDGE) / 6 : at.y > window.innerHeight - EDGE ? (at.y - window.innerHeight + EDGE) / 6 : 0;
        if (by !== 0) {
          window.scrollBy(0, by);
          follow();
        }
        frame = requestAnimationFrame(scroll);
      };
      const onPointerMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointer) return;
        at = { x: ev.clientX, y: ev.clientY };
        if (!moving) {
          if (Math.hypot(at.x - from.x, at.y - from.y) < THRESHOLD) return;
          moving = true;
          setDragging(item.dataset.itemKey ?? null);
          document.documentElement.classList.add('is-dragging');
          const shown = item.querySelector<HTMLElement>('[data-drag-picture]') ?? item;
          const copy = shown.cloneNode(true) as HTMLElement;
          copy.style.width = `${Math.min(shown.getBoundingClientRect().width, 200)}px`;
          picture.current?.replaceChildren(copy);
          frame = requestAnimationFrame(scroll);
        }
        ev.preventDefault();
        follow();
      };
      const end = (dropped: boolean) => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey, true);
        cancelAnimationFrame(frame);
        stop.current = null;
        if (!moving) return;
        document.documentElement.classList.remove('is-dragging');
        picture.current?.replaceChildren();
        ended.current = true;
        setTimeout(() => (ended.current = false), 0);
        setDragging(null);
        setMark(null);
        if (!dropped || target === null) return;
        // Where the item stands now: the list may have changed under the drag.
        const now = itemsIn(root.current).findIndex((el) => el.dataset.itemKey === item.dataset.itemKey);
        if (now !== -1) move.current(now, target > now ? target - 1 : target);
      };
      const onUp = (ev: PointerEvent) => ev.pointerId === pointer && end(true);
      const onCancel = (ev: PointerEvent) => ev.pointerId === pointer && end(false);
      const onKey = (ev: globalThis.KeyboardEvent) => {
        if (ev.key !== 'Escape' || !moving) return;
        ev.preventDefault();
        ev.stopPropagation();
        end(false);
      };
      window.addEventListener('pointermove', onPointerMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey, true);
      stop.current = () => end(false);
    },
    [locked, root, landing],
  );

  return {
    dragging,
    start,
    justDragged: () => ended.current,
    layer: (
      <>
        <div ref={picture} className="drag-picture" aria-hidden="true" />
        {mark ? <div className="drag-mark" aria-hidden="true" style={mark} /> : null}
      </>
    ),
  };
}

/** The step an arrow key moves an item: left and up towards the first, right and down towards the last. */
const STEP: Record<string, number> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };

/** An item's handle: drags it, and moves it with the arrow keys, keeping the focus. */
export function Grip({ name, index, drag, move, disabled = false, className = '' }: { name: string; index: number; drag: DragOrder; move: (from: number, to: number) => void; disabled?: boolean; className?: string }) {
  const label = fill(t.editor.list.grip, { item: name });
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = STEP[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const handle = e.currentTarget;
    move(index, index + step);
    // The item's node moves with it; the browser drops the focus of a node that is moved.
    requestAnimationFrame(() => handle.focus());
  };
  return (
    <button
      type="button"
      data-handle=""
      className={`icbtn grip ${className}`.trim()}
      aria-label={label}
      title={label}
      disabled={disabled}
      onPointerDown={(e) => {
        // The card under it may begin a drag of its own with a mouse.
        e.stopPropagation();
        drag.start(e, index, { handle: true });
      }}
      onKeyDown={onKeyDown}
    >
      <Icon name="grip" />
    </button>
  );
}

/** After a change of order the items settle into their new places (`--t-1`): the one motion it has. */
export function useSettle(root: RefObject<HTMLElement | null>, order: string): void {
  const places = useRef(new Map<string, { x: number; y: number }>());
  const was = useRef(order);
  useLayoutEffect(() => {
    const box = root.current;
    if (!box || typeof box.animate !== 'function') return;
    const origin = box.getBoundingClientRect();
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const now = new Map<string, { x: number; y: number }>();
    for (const el of itemsIn(box)) {
      const r = el.getBoundingClientRect();
      const at = { x: r.left - origin.left, y: r.top - origin.top };
      const key = el.dataset.itemKey!;
      now.set(key, at);
      const old = places.current.get(key);
      if (old && order !== was.current && !still && (Math.abs(old.x - at.x) > 1 || Math.abs(old.y - at.y) > 1)) {
        el.animate([{ transform: `translate(${old.x - at.x}px, ${old.y - at.y}px)` }, { transform: 'none' }], { duration: 160, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
      }
    }
    places.current = now;
    was.current = order;
  });
}

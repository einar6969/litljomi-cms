'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';

/** The label of the control's checked choice. */
const checkedIn = (box: HTMLElement | null): HTMLElement | null => box?.querySelector<HTMLInputElement>('input:checked')?.closest('label') ?? null;

/**
 * The glider in a segmented control (`.seg`, docs/design/editor-craft.md section 1): one surface
 * behind the checked choice, which travels on the snap spring when another is chosen (globals.css,
 * `.seg[data-glide='move']`). It is placed without motion on mount, on a resize, and travels when a
 * choice changes, by the editor's hand (a `change` event) or from outside (`current`). Before it is
 * placed, and without JavaScript, the checked choice keeps its own surface. The control holds a
 * `<span className="glider" aria-hidden="true" />` as its first child.
 */
export function useSegGlider(seg: RefObject<HTMLElement | null>, current?: unknown): void {
  const at = useRef<HTMLElement | null>(null);
  const place = useRef((label: HTMLElement | null, move: boolean) => {
    const box = seg.current;
    const mark = box?.querySelector<HTMLElement>(':scope > .glider');
    if (!box || !mark) return;
    if (!label) {
      at.current = null;
      delete box.dataset.glide;
      return;
    }
    // A re-measure of the choice it is already on (a resize) never stops a move that is under way.
    const same = at.current === label;
    box.dataset.glide = (move && at.current !== null && !same) || (same && box.dataset.glide === 'move') ? 'move' : 'still';
    at.current = label;
    mark.style.transform = `translate(${label.offsetLeft}px, ${label.offsetTop}px)`;
    mark.style.width = `${label.offsetWidth}px`;
    mark.style.height = `${label.offsetHeight}px`;
  });
  useLayoutEffect(() => {
    const box = seg.current;
    if (!box) return;
    place.current(checkedIn(box), false);
    const changed = (event: Event) => {
      const input = event.target;
      if (input instanceof HTMLInputElement && input.checked) place.current(input.closest('label'), true);
    };
    box.addEventListener('change', changed);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => place.current(checkedIn(box), false));
    observer?.observe(box);
    return () => {
      box.removeEventListener('change', changed);
      observer?.disconnect();
    };
  }, [seg]);
  useLayoutEffect(() => place.current(checkedIn(seg.current), true), [seg, current]);
}

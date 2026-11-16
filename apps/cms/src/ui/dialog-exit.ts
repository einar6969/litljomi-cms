'use client';

import { useCallback, useEffect, useRef, type RefObject } from 'react';

/** A CSS time (`0.12s`, `120ms`) in milliseconds. */
const msOf = (time: string): number => {
  const value = Number.parseFloat(time);
  if (Number.isNaN(value)) return 0;
  return time.trim().endsWith('ms') ? value : value * 1000;
};

/**
 * How long a closed dialog's exit runs (globals.css, `.help-dialog` and `.picker`), in ms: its
 * longest transition with its delay. 0 where it does not run: a browser that cannot keep a closing
 * dialog in the top layer (no transition of `overlay`), reduced motion (the durations are then
 * 0.01 ms) or no stylesheet at all (jsdom).
 */
export function exitMs(element: Element): number {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function' || !CSS.supports('overlay', 'auto')) return 0;
  const style = getComputedStyle(element);
  const durations = style.transitionDuration.split(',').map(msOf);
  const delays = style.transitionDelay.split(',').map(msOf);
  const longest = Math.max(0, ...durations.map((duration, i) => duration + (delays[i % delays.length] ?? 0)));
  return longest > 1 ? longest : 0;
}

/**
 * Closing a modal `<dialog>` with its exit (docs/design/editor-craft.md section 1). The returned
 * `leave` closes the dialog at once (the page is no longer inert, so `beforeExit` can give focus
 * back), and calls `done` once the exit has run: the caller unmounts the dialog then. Nothing the
 * editor asked for waits for it. Another `leave` once the dialog is closed (its own close event,
 * after `leave` closed it) does nothing.
 */
export function useDialogExit(dialog: RefObject<HTMLDialogElement | null>, done: () => void): (beforeExit?: () => void) => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const left = useRef(false);
  const doneRef = useRef(done);
  doneRef.current = done;
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return useCallback(
    (beforeExit?: () => void) => {
      const element = dialog.current;
      if (timer.current !== null || (left.current && !element?.open)) return;
      left.current = true;
      if (element?.open && typeof element.close === 'function') element.close();
      beforeExit?.();
      const wait = element ? exitMs(element) : 0;
      if (wait === 0) {
        doneRef.current();
        return;
      }
      timer.current = setTimeout(() => {
        timer.current = null;
        doneRef.current();
      }, wait);
    },
    [dialog],
  );
}

/** The element last pressed, and when: Safari does not focus a button it clicks, so the focused
 *  element alone cannot name the control that opened a dialog. */
let lastPress: { element: Element; at: number } | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target instanceof Element) lastPress = { element: event.target, at: Date.now() };
    },
    { capture: true, passive: true },
  );
}

/** The control that opened a dialog: `hint` when it is one, else the element pressed in the last second. */
function invokerOf(hint: Element | null | undefined): Element | null {
  if (hint && hint !== document.body && hint.isConnected) return hint;
  return lastPress && Date.now() - lastPress.at < 1000 && lastPress.element.isConnected ? lastPress.element : null;
}

/**
 * Opens a modal `<dialog>` from the control that opened it (docs/design/editor-craft.md section 1):
 * `--ox` and `--oy` (globals.css, `.help-dialog` and `.picker`) are 40 % of the way from the
 * viewport's centre, where the dialog sits, to the control's centre, so it grows out of that side
 * and goes back there when it closes. Without a control it starts 6 px above its place.
 */
export function showModalFrom(element: HTMLDialogElement, invoker?: Element | null): void {
  const from = invokerOf(invoker);
  if (from) {
    const box = from.getBoundingClientRect();
    element.style.setProperty('--ox', `${Math.round((box.left + box.width / 2 - window.innerWidth / 2) * 0.4)}px`);
    element.style.setProperty('--oy', `${Math.round((box.top + box.height / 2 - window.innerHeight / 2) * 0.4)}px`);
  } else {
    element.style.setProperty('--ox', '0px');
    element.style.setProperty('--oy', '-6px');
  }
  element.showModal();
}

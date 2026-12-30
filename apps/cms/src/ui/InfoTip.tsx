'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

/** How long a mouse rests on the icon before the tooltip opens, and how long it may be away before it closes. */
const OPEN_MS = 120;
const CLOSE_MS = 160;
/** The tooltip keeps this far from the window's edges. */
const EDGE = 8;

type Why = { hover: boolean; focus: boolean; pinned: boolean };
const NONE: Why = { hover: false, focus: false, pinned: false };

// One tooltip open at a time: opening one closes the one before.
let closeOpen: (() => void) | null = null;

/**
 * A small (i) beside a label that explains it, in a tooltip of the editor's own (`.tip`), never the
 * browser's `title`. The icon is a real button named `label`; the tooltip describes it
 * (`aria-describedby`), so a screen reader reads the text with the button.
 *
 * It opens when a mouse rests on the icon, when the keyboard focuses it, and on a tap or a click,
 * which pins it open; a touch never hovers, so a tap is how a finger opens it. It stays open while
 * the pointer is on the tooltip itself, until Escape, the focus leaving, a press elsewhere or a
 * second press on the icon (WCAG 1.4.13: dismissable, hoverable, persistent). It sits above the
 * icon, kept inside the window and inside the nearest `[data-tip-bounds]` (a page's content, say),
 * or below the icon where there is no room above.
 */
export function InfoTip({ label, children, face }: { label: string; children: ReactNode; /** What is pressed, in place of the (i), where `label` already says all that the tooltip does. */ face?: ReactNode }) {
  const id = useId();
  const [why, setWhy] = useState<Why>(NONE);
  const open = why.hover || why.focus || why.pinned;
  const wrap = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  // The focus a press gives the button is not the keyboard's: the press itself decides.
  const pressing = useRef(false);

  const later = (fn: () => void, ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(fn, ms);
  };
  const close = () => {
    window.clearTimeout(timer.current);
    setWhy(NONE);
  };

  // While open: the only one open, and closed by Escape or a press anywhere else.
  useEffect(() => {
    if (!open) return;
    const mine = () => setWhy(NONE);
    if (closeOpen && closeOpen !== mine) closeOpen();
    closeOpen = mine;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The tooltip alone: not the dialog it stands in as well.
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    const onPress = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setWhy(NONE);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPress);
      if (closeOpen === mine) closeOpen = null;
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Inside the window: shifted sideways from the icon's centre as far as needed, and below the
  // icon when there is no room above. Measured once it is laid out, before it is painted.
  useLayoutEffect(() => {
    const node = tip.current;
    if (!open || !node) return;
    node.style.setProperty('--tip-shift', '0px');
    node.removeAttribute('data-below');
    const box = node.getBoundingClientRect();
    const area = node.closest('[data-tip-bounds]')?.getBoundingClientRect();
    // A dialog's content cuts off what leaves it: the tooltip keeps clear of its edges as of the window's.
    const body = node.closest('.dlg-body')?.getBoundingClientRect();
    const left = Math.max(EDGE, area?.left ?? 0, (body?.left ?? 0) + EDGE);
    const right = Math.min(document.documentElement.clientWidth - EDGE, area?.right ?? Infinity, (body?.right ?? Infinity) - EDGE);
    const shift = box.right > right ? right - box.right : box.left < left ? left - box.left : 0;
    node.style.setProperty('--tip-shift', `${Math.round(shift)}px`);
    // In a dialog, what its content has scrolled under its head is out of sight too.
    if (box.top < Math.max(EDGE, body?.top ?? 0)) node.setAttribute('data-below', '');
  }, [open]);

  return (
    <span
      ref={wrap}
      className="tip-wrap"
      onPointerEnter={(event) => {
        if (event.pointerType === 'touch') return;
        later(() => setWhy((w) => ({ ...w, hover: true })), open ? 0 : OPEN_MS);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'touch') return;
        later(() => setWhy((w) => ({ ...w, hover: false })), CLOSE_MS);
      }}
    >
      <button
        type="button"
        className="tip-btn"
        aria-label={label}
        aria-describedby={face ? undefined : id}
        onPointerDown={() => {
          pressing.current = true;
          window.setTimeout(() => (pressing.current = false), 0);
        }}
        onFocus={() => {
          if (!pressing.current) setWhy((w) => ({ ...w, focus: true }));
        }}
        onBlur={() => setWhy((w) => ({ ...w, focus: false, pinned: false }))}
        onClick={() => {
          // A press pins it open; a press on one already pinned (or opened from the keyboard) closes it.
          if (why.pinned || why.focus) close();
          else setWhy((w) => ({ ...w, pinned: true }));
        }}
      >
        {face ?? <Icon name="info" />}
      </button>
      <span ref={tip} id={id} role="tooltip" className="tip tip-info" data-open={open ? '' : undefined}>
        {children}
      </span>
    </span>
  );
}

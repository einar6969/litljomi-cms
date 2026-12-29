'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { t } from '@/i18n/is';
import { useDialogExit } from './dialog-exit';
import { Icon, type IconName } from './Icon';

/**
 * The three overlays (docs/design-system.md, "Overlays"). `simple`: a question or a few words on one white
 * surface in the middle of the screen. `collection`: things to choose from, on white surfaces over the
 * grey ground, the whole screen below 768 px (the pickers). `panel`: the details of what is behind it,
 * floating at the right, a bottom sheet below 768 px (an image, the history, a file).
 */
export type DialogShape = 'simple' | 'collection' | 'panel';

/** Opens it as a modal. jsdom has no modal dialogs: there it is only shown. */
function show(element: HTMLDialogElement) {
  if (element.open) return;
  if (typeof element.showModal === 'function') element.showModal();
  else element.setAttribute('open', '');
}

type Props = {
  /** The dialog's heading, and its accessible name. */
  title: ReactNode;
  /** A line under the heading, part of the name too (the field a picker is for). */
  sub?: ReactNode;
  shape?: DialogShape;
  /** What a simple dialog is about, in a tile over its heading; `danger` where it takes something away. */
  icon?: { name: IconName; danger?: boolean };
  /** Controls in the head, before the close button (a panel's way to the next image). */
  tools?: ReactNode;
  /**
   * A second step inside the dialog, and the way back from it, in the heading's place. While it is
   * given, Escape (and a phone's back gesture) goes back too, rather than close the dialog, but not
   * while locked. `titled`: the step has a heading of its own, which stays under the way back and takes
   * the focus.
   */
  back?: { label: string; onBack: () => void; titled?: boolean };
  /** Called once the dialog has closed and its exit has run: the caller unmounts it then. */
  onClosed: () => void;
  /** The control that opened the dialog: it takes the focus back as the dialog closes. */
  returnFocus?: RefObject<HTMLElement | null>;
  /** A sentence that describes the dialog (a question's text), by its id. */
  describedBy?: string;
  /**
   * The dialog's content; given the function that closes it, for a Cancel button, and `lock`: while
   * locked (a request on its way whose answer is said inside), nothing closes it, Escape, the
   * backdrop and the close button included.
   */
  children: (close: () => void, lock: (locked: boolean) => void) => ReactNode;
  className?: string;
  testId?: string;
};

/**
 * A native modal `<dialog>` (the editor's one dialog, docs/design-system.md, "Interaction principles"): Escape,
 * the focus trap and the inert page come with `showModal`. Mounted when it opens; closing runs its
 * exit (ui/dialog-exit.ts) and then calls `onClosed`. The first element inside with
 * `data-autofocus` takes the focus as it opens (a question's „Hætta við“; with the value `pointer`, not
 * on a touch screen, where a field's keyboard would cover what the dialog shows); otherwise the browser's
 * own choice. Focus goes back to `returnFocus` as it closes, or, when that control is gone (a menu
 * item), stays wherever the page puts it.
 */
export function Dialog({ title, sub, shape = 'simple', icon, tools, back, onClosed, returnFocus, describedBy, children, className = '', testId }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const subId = `${titleId}-sub`;
  const giveFocusBack = () => returnFocus?.current?.focus();
  const leave = useDialogExit(dialog, onClosed);
  const lockedRef = useRef(false);
  const [locked, setLocked] = useState(false);
  const lock = useCallback((next: boolean) => {
    lockedRef.current = next;
    setLocked(next);
  }, []);
  const close = () => {
    if (!lockedRef.current) leave(giveFocusBack);
  };
  /** Escape, or the platform's way to dismiss a dialog. */
  const dismiss = () => {
    if (!back) close();
    else if (!lockedRef.current) back.onBack();
  };
  // A dialog opened from this one (the library, from an image's panel) is its child to React, though it
  // stands beside it in the page: React hands its events on to this one, and they are not this one's.
  const own = (target: EventTarget) => dialog.current?.contains(target as Node) ?? false;
  // A click closes from the backdrop only when it also began there (not a selection dragged out).
  const downOnBackdrop = useRef(false);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    show(element);
    const first = element.querySelector<HTMLElement>('[data-autofocus]');
    const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    if (first && !(touch && first.dataset.autofocus === 'pointer')) first.focus();
    return () => {
      if (document.activeElement === null || document.activeElement === document.body) returnFocus?.current?.focus();
    };
    // Once, as it opens.
  }, []);

  // While locked, Escape does nothing, wherever it is pressed: neither the browser closes the dialog by
  // it, nor does what stands behind it hear it (the sidebar's drawer, a file's panel). The control that sent the request is disabled
  // meanwhile, so the focus is on the page and not in the dialog, whose own handler then hears no key; and
  // a browser that was refused one close lets the next Escape through, without asking.
  useEffect(() => {
    if (!locked) return;
    const stop = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('keydown', stop, true);
    return () => document.removeEventListener('keydown', stop, true);
  }, [locked]);

  // Into the second step: the control that opened it is gone, and the way back (or the step's heading) takes the focus.
  const stepped = back !== undefined;
  const titled = back?.titled === true;
  const backButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (stepped) (titled ? heading : backButton).current?.focus();
  }, [stepped, titled]);

  return createPortal(
    <dialog
      ref={dialog}
      className={`dlg dlg-${shape} ${className}`.trim()}
      aria-labelledby={sub ? `${titleId} ${subId}` : titleId}
      aria-describedby={describedBy}
      data-testid={testId}
      onClose={(e) => {
        if (!own(e.target)) return;
        // Closed by the browser itself all the same (a phone's back gesture, twice): the answer is still to
        // be said here, so it is opened again.
        if (lockedRef.current) show(e.currentTarget);
        else close();
      }}
      onCancel={(e) => {
        if (!own(e.target)) return;
        e.preventDefault();
        dismiss();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && own(e.target)) {
          e.preventDefault();
          dismiss();
        }
      }}
      onPointerDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && downOnBackdrop.current) close();
        downOnBackdrop.current = false;
      }}
    >
      <div className="dlg-head" data-titled={titled || undefined}>
        {icon ? (
          <span className="dlg-tile" data-danger={icon.danger || undefined}>
            <Icon name={icon.name} />
          </span>
        ) : null}
        {back ? (
          <button ref={backButton} type="button" className="btn btn-quiet dlg-back" disabled={locked} onClick={back.onBack}>
            <Icon name="chevronLeft" size={20} />
            {back.label}
          </button>
        ) : null}
        <div className={back && !titled ? 'dlg-title sr-only' : 'dlg-title'}>
          <h2 id={titleId} ref={heading} tabIndex={titled ? -1 : undefined}>
            {title}
          </h2>
          {sub ? (
            <p id={subId} className="help">
              {sub}
            </p>
          ) : null}
        </div>
        <div className="dlg-tools">
          {tools}
          {/* First by the browser's own choice, but for what `tools` puts before it. */}
          <button type="button" className="icbtn" aria-label={t.app.helpDialog.close} disabled={locked} onClick={close} data-autofocus={tools ? '' : undefined}>
            <Icon name="close" />
          </button>
        </div>
      </div>
      <div className="dlg-body">{children(close, lock)}</div>
    </dialog>,
    document.body,
  );
}

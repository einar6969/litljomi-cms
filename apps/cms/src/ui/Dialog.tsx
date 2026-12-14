'use client';

import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { t } from '@/i18n/is';
import { useDialogExit } from './dialog-exit';
import { Icon } from './Icon';

/**
 * `centred`: a question or a small form in the middle of the screen. `panel`: a side panel at the
 * right from 768 px, a bottom sheet below (the entry's history).
 */
export type DialogShape = 'centred' | 'panel';

type Props = {
  /** The dialog's heading, and its accessible name. */
  title: ReactNode;
  shape?: DialogShape;
  /** Called once the dialog has closed and its exit has run: the caller unmounts it then. */
  onClosed: () => void;
  /** The control that opened the dialog: it takes the focus back as the dialog closes. */
  returnFocus?: RefObject<HTMLElement | null>;
  /** A sentence that describes the dialog (a question's text), by its id. */
  describedBy?: string;
  /** The dialog's content; given the function that closes it, for a Cancel button. */
  children: (close: () => void) => ReactNode;
  className?: string;
  testId?: string;
};

/**
 * A native modal `<dialog>` (Phase C's one dialog, docs/plans/phase-c.md "Shared pieces"): Escape,
 * the focus trap and the inert page come with `showModal`. Mounted when it opens; closing runs its
 * exit (ui/dialog-exit.ts) and then calls `onClosed`. The first element inside with
 * `data-autofocus` takes the focus as it opens (a question's „Hætta við“); otherwise the browser's
 * own choice. Focus goes back to `returnFocus` as it closes, or, when that control is gone (a menu
 * item), stays wherever the page puts it.
 */
export function Dialog({ title, shape = 'centred', onClosed, returnFocus, describedBy, children, className = '', testId }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const giveFocusBack = () => returnFocus?.current?.focus();
  const leave = useDialogExit(dialog, onClosed);
  const close = () => leave(giveFocusBack);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    // jsdom has no modal dialogs: there it is only shown.
    if (!element.open) {
      if (typeof element.showModal === 'function') element.showModal();
      else element.setAttribute('open', '');
    }
    element.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => {
      if (document.activeElement === null || document.activeElement === document.body) returnFocus?.current?.focus();
    };
    // Once, as it opens.
  }, []);

  return createPortal(
    <dialog
      ref={dialog}
      className={`dlg dlg-${shape} ${className}`.trim()}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      data-testid={testId}
      onClose={close}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dlg-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icbtn" aria-label={t.app.helpDialog.close} onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      <div className="dlg-body">{children(close)}</div>
    </dialog>,
    document.body,
  );
}

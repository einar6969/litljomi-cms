'use client';

import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { t } from '@/i18n/is';
import { linkButtonClasses, Button } from './Button';
import { Icon } from './Icon';
import { useShell } from './Shell';

/**
 * The sidebar's "Hjálp": a button that opens a modal `<dialog>` (the library picker's pattern: native
 * modal, so Escape and the focus trap come with it; focus returns to the button once the dialog has gone). The
 * dialog offers the support address as selectable text, a mailto link and a copy action. The copy
 * is announced in a polite live region; if the clipboard is missing or refuses, the address text is
 * selected instead and nothing claims it was copied.
 */
export function HelpDialog() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={trigger} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="help" />
        {t.app.help}
      </button>
      {open ? (
        <HelpDialogBody trigger={trigger} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function HelpDialogBody({ trigger, onClose }: { trigger: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const { menuButton } = useShell();
  const d = t.app.helpDialog;
  const email = t.app.helpEmail;
  const uid = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const address = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    // Focus goes back after the dialog has left the document: while it is open as a modal the rest
    // of the page is inert, and focus() on the trigger from the close handler does nothing. Below
    // the sidebar breakpoint the trigger can be hidden again by then (Escape also closes the
    // drawer); the drawer's menu button takes it then.
    return () => {
      const back = trigger.current;
      back?.focus();
      if (document.activeElement !== back) menuButton.current?.focus();
    };
  }, []);

  function selectAddress() {
    const node = address.current;
    const selection = window.getSelection();
    if (!node || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(email);
      setCopied(true);
    } catch {
      setCopied(false);
      selectAddress();
    }
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="help-dialog"
      aria-labelledby={`${uid}-title`}
      aria-describedby={`${uid}-body`}
      data-testid="help-dialog"
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="help-dialog-head">
        <h2 id={`${uid}-title`}>{d.title}</h2>
        <button type="button" className="icbtn" aria-label={d.close} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="help-dialog-body">
        <p id={`${uid}-body`}>{d.body}</p>
        <p className="help-dialog-address">
          <code ref={address}>{email}</code>
        </p>
        <p className="help" role="status" aria-live="polite" data-testid="help-copied">
          {copied ? d.copied : ''}
        </p>
      </div>
      <div className="help-dialog-foot">
        <a className={linkButtonClasses('ink')} href={`mailto:${email}`}>
          {d.send}
        </a>
        <Button onClick={() => void copy()}>{d.copy}</Button>
      </div>
    </dialog>,
    document.body,
  );
}

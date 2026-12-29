'use client';

import { useId, useMemo, useRef, useState, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { linkButtonClasses } from './Button';
import { Dialog } from './Dialog';
import { HelpPageLink } from './HelpLink';
import { Icon } from './Icon';
import { HelpRequestForm } from './HelpRequest';
import { useShell } from './Shell';

/**
 * The sidebar's "Hjálp", or a link-like button with its own words (the start page's help line): a
 * button that opens the shared dialog (ui/Dialog, centred: native modal, so
 * Escape and the focus trap come with it; focus returns to the button as it closes). The dialog
 * offers the support address as selectable text with its copy button beside it, and a mailto link. The copy is
 * announced in a polite live region; if the clipboard is missing or refuses, the address text is
 * selected instead and nothing claims it was copied. While a request for help is on its way nothing
 * closes the dialog, the link to the help page included: its answer is said here.
 */
export function HelpDialog({ label, className }: { label?: string; className?: string } = {}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={trigger} type="button" aria-haspopup="dialog" className={className} onClick={() => setOpen(true)}>
        {label === undefined ? <Icon name="help" /> : null}
        {label ?? t.app.help}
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
  const bodyId = useId();
  const address = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);

  // Focus goes back to "Hjálp" as the dialog closes. Below the sidebar breakpoint the trigger can be
  // hidden by then (the drawer closed); the drawer's menu button takes it then.
  const returnFocus = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        const back = trigger.current;
        return back && back.offsetParent !== null ? back : (menuButton.current ?? back);
      },
    }),
    [trigger, menuButton],
  );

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

  return (
    <Dialog title={d.title} icon={{ name: 'lifeBuoy' }} describedBy={bodyId} returnFocus={returnFocus} onClosed={onClose} className="help-dialog" testId="help-dialog">
      {(_close, lock) => (
        <div className="help-dialog-body">
          <HelpPageLink held={sending} />
          <p id={bodyId}>{d.body}</p>
          {/* Inside a tenant whose switch is on: a request sent from here (SV-01). Otherwise nothing. */}
          <HelpRequestForm
            onSending={(on) => {
              lock(on);
              setSending(on);
            }}
          />
          <div className="help-dialog-address">
            <code ref={address}>{email}</code>
            <button type="button" className="icbtn" aria-label={d.copy} title={d.copy} onClick={() => void copy()}>
              <Icon name={copied ? 'check' : 'copy'} />
            </button>
          </div>
          <div className="dlg-acts">
            <span className="help" role="status" aria-live="polite" data-testid="help-copied">
              {copied ? d.copied : ''}
            </span>
            <a className={linkButtonClasses('ink')} href={`mailto:${email}`}>
              <Icon name="mail" />
              {d.send}
            </a>
          </div>
        </div>
      )}
    </Dialog>
  );
}

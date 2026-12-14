'use client';

import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';
import { ChangePasswordForm } from './ChangePasswordForm';

type Props = { email: string; hasAuthenticator: boolean };

/**
 * The account's „Lykilorð“ row: dots and „Breyta lykilorði“, which opens the password form in place
 * (ChangePasswordForm, unchanged in what it sends and when). „Hætta við“ closes it; a change closes
 * it too and says so here, in a region that is always in the page so the message is heard. The
 * fields take the focus as the form opens, and the button takes it back as it closes.
 */
export function PasswordRow({ email, hasAuthenticator }: Props) {
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const formBox = useRef<HTMLDivElement>(null);
  // Where the focus goes after the form opens or closes; null before the first toggle.
  const moved = useRef<'form' | 'button' | null>(null);

  useEffect(() => {
    if (moved.current === 'form') formBox.current?.querySelector<HTMLInputElement>('input:not([hidden])')?.focus();
    if (moved.current === 'button') opener.current?.focus();
    moved.current = null;
  }, [open]);

  const show = () => {
    moved.current = 'form';
    setChanged(false);
    setOpen(true);
  };
  const hide = (done: boolean) => {
    moved.current = 'button';
    setChanged(done);
    setOpen(false);
  };

  return (
    <>
      {open ? (
        <div ref={formBox}>
          <ChangePasswordForm email={email} hasAuthenticator={hasAuthenticator} onChanged={() => hide(true)} onCancel={() => hide(false)} />
        </div>
      ) : (
        <div className="acct-pw">
          <span className="acct-dots" aria-hidden="true">
            ••••••••••
          </span>
          <Button ref={opener} onClick={show}>
            {t.account.changePassword}
          </Button>
        </div>
      )}
      {/* Always in the page, so a screen reader hears the message when it arrives. */}
      <div role="status" className="acct-status">
        {changed ? <Notice tone="success">{t.account.changed}</Notice> : null}
      </div>
    </>
  );
}

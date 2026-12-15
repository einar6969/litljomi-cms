'use client';

import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';
import { ChangePasswordForm } from './ChangePasswordForm';
import { RequestReset } from './RequestReset';

type Props = { email: string; hasAuthenticator: boolean };

/**
 * The account's „Lykilorð“ row: dots and „Breyta lykilorði“, which opens the password form in place
 * (ChangePasswordForm, unchanged in what it sends and when). „Hætta við“ closes it; a change closes
 * it too and says so here, in a region that is always in the page so the message is heard. The
 * fields take the focus as the form opens, and the button takes it back as it closes.
 *
 * The form's „Gleymt lykilorð?“ puts the reset request in the form's place (RequestReset), so what
 * was typed is gone. Its „Hætta við“ goes back to the form, with the focus on „Gleymt lykilorð?“;
 * „Til baka“, once the request is made, closes the row.
 */
export function PasswordRow({ email, hasAuthenticator }: Props) {
  const [view, setView] = useState<'closed' | 'form' | 'reset'>('closed');
  const [changed, setChanged] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const formBox = useRef<HTMLDivElement>(null);
  // Where the focus goes after the view changes; null before the first change, and for the reset
  // request, which takes the focus itself.
  const moved = useRef<'form' | 'forgot' | 'button' | null>(null);

  useEffect(() => {
    if (moved.current === 'form') formBox.current?.querySelector<HTMLInputElement>('input:not([hidden])')?.focus();
    if (moved.current === 'forgot') formBox.current?.querySelector<HTMLButtonElement>('.lnk')?.focus();
    if (moved.current === 'button') opener.current?.focus();
    moved.current = null;
  }, [view]);

  const show = () => {
    moved.current = 'form';
    setChanged(false);
    setView('form');
  };
  const hide = (done: boolean) => {
    moved.current = 'button';
    setChanged(done);
    setView('closed');
  };
  const backToForm = () => {
    moved.current = 'forgot';
    setView('form');
  };

  return (
    <>
      {view === 'form' ? (
        <div ref={formBox}>
          <ChangePasswordForm
            email={email}
            hasAuthenticator={hasAuthenticator}
            onChanged={() => hide(true)}
            onCancel={() => hide(false)}
            onForgot={() => setView('reset')}
          />
        </div>
      ) : view === 'reset' ? (
        <RequestReset email={email} onCancel={backToForm} onBack={() => hide(false)} />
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

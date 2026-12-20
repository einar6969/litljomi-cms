'use client';

import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { ChangePasswordForm } from './ChangePasswordForm';
import { RequestReset } from './RequestReset';

type Props = { email: string; hasAuthenticator: boolean };

/**
 * The account's „Lykilorð“ row: „Breyta“ (read as „Breyta lykilorði“), which opens the password form in place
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
    <section className="acct-row" aria-labelledby="acct-password">
      <span className="icon-tile">
        <Icon name="lock" />
      </span>
      <div className="acct-row-t">
        <h2 id="acct-password">{t.login.passwordLabel}</h2>
        {/* What a change does to other devices is said once the form is open: at rest it would read as a thing to do. */}
        {view === 'form' ? (
          <p id="acct-password-help" className="help">
            {t.account.passwordHelp}
          </p>
        ) : null}
      </div>
      {view === 'form' ? (
        <div ref={formBox} role="group" aria-labelledby="acct-password" aria-describedby="acct-password-help" className="acct-row-form">
          <ChangePasswordForm
            email={email}
            hasAuthenticator={hasAuthenticator}
            onChanged={() => hide(true)}
            onCancel={() => hide(false)}
            onForgot={() => setView('reset')}
          />
        </div>
      ) : view === 'reset' ? (
        <div className="acct-row-form">
          <RequestReset email={email} onCancel={backToForm} onBack={() => hide(false)} />
        </div>
      ) : (
        <Button ref={opener} onClick={show} aria-label={t.account.changePassword}>
          {t.account.change}
        </Button>
      )}
      {/* Always in the page, so a screen reader hears the message when it arrives. */}
      <div role="status" className="acct-status">
        {changed ? <Notice tone="success">{t.account.changed}</Notice> : null}
      </div>
    </section>
  );
}

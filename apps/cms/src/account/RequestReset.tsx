'use client';

import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { requestPasswordReset } from '@/lib/auth/request-password-reset';
import { Button } from '@/ui/Button';

const TITLE_ID = 'account-reset-title';
const TEXT_ID = 'account-reset-text';

type Props = {
  /** The signed-in account's address, as Auth verifies it: shown, and where the link is sent. */
  email: string;
  /** „Hætta við“, before anything is sent. */
  onCancel: () => void;
  /** „Til baka“, after the request. */
  onBack: () => void;
};

/**
 * „Gleymt lykilorð?“ on the account page, in the password form's place: it names the account's
 * address and asks before sending, then says to look in the mailbox. The request is the sign-in
 * page's own (lib/auth/request-password-reset.ts), and the mailed link goes the same way from there,
 * the authenticator's code included. The editor stays signed in. As there, the answer is the same
 * whatever Auth answers, and it never says that a mail was sent.
 *
 * Each of the two steps takes the focus as it appears, as a group named by its heading and described
 * by its text, so a screen reader reads both; not its button, so a held Enter sends nothing. While
 * the request runs the send button keeps the focus (`aria-disabled`) and a second press is ignored.
 */
export function RequestReset({ email, onCancel, onBack }: Props) {
  const [step, setStep] = useState<'ask' | 'sending' | 'asked'>('ask');
  const panel = useRef<HTMLDivElement>(null);
  const running = useRef(false);
  const asked = step === 'asked';
  const [before, after] = t.account.resetText.split('{email}');

  useEffect(() => panel.current?.focus(), [asked]);

  async function send() {
    if (running.current) return;
    running.current = true;
    setStep('sending');
    await requestPasswordReset(email);
    setStep('asked');
  }

  return (
    <div ref={panel} role="group" tabIndex={-1} aria-labelledby={TITLE_ID} aria-describedby={TEXT_ID} className="acct-form">
      <div className="acct-reset">
        <h3 id={TITLE_ID}>{asked ? t.account.resetAskedTitle : t.account.resetTitle}</h3>
        <p id={TEXT_ID}>
          {asked ? (
            t.account.resetAsked
          ) : (
            <>
              {before}
              <span className="acct-addr">{email}</span>
              {after}
            </>
          )}
        </p>
      </div>
      <div className="acct-act">
        {asked ? (
          <Button onClick={onBack}>{t.account.resetBack}</Button>
        ) : (
          <>
            <Button variant="ink" aria-disabled={step === 'sending' || undefined} onClick={send}>
              {step === 'sending' ? t.account.resetSending : t.account.resetSend}
            </Button>
            <Button disabled={step === 'sending'} onClick={onCancel}>
              {t.trash.cancel}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

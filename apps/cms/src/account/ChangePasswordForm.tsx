'use client';

import { useRef, useState, type FormEvent } from 'react';
import { verifyTotpCode } from '@/app/auth/password/TotpCodeForm';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button } from '@/ui/Button';
import { Field, describedByOf } from '@/ui/Field';
import { Notice } from '@/ui/Notice';
import { PasswordField } from '@/ui/PasswordField';
import { useHydrated } from '@/ui/useHydrated';
import { currentPasswordFailure, newPasswordFailure, type ChangePasswordFailure } from './outcome';

const CODE = /^[0-9]{6}$/;
const FIELD_IDS = { current: 'current-password', new: 'new-password', code: 'account-code' } as const;

type Props = {
  /** The signed-in account's address: what the form signs in with, and a password manager's user name. */
  email: string;
  /** The account has a verified TOTP factor: Auth sets its password only from an `aal2` session. */
  hasAuthenticator: boolean;
  /** Told once Auth has set the new password (the account row then closes the form and says so). */
  onChanged?: () => void;
  /** A „Hætta við“ beside the submit button, which closes the form; disabled while a change runs. */
  onCancel?: () => void;
  /** A „Gleymt lykilorð?“ at the end of the current password's label line; disabled while a change runs. */
  onForgot?: () => void;
};

/**
 * The account page's password form: the current password and the new one, and for an account with
 * an authenticator its six-digit code. Everything runs in the browser, straight with Auth and the
 * publishable key, so neither password reaches the CMS server (spec §4.4), in three steps:
 *
 * 1. A sign-in with the account's address and the current password. This is what proves the
 *    current password: Auth's `update_password_require_current_password` stays off (spec §4.4), so
 *    it ignores a `current_password` sent with the update. It is the form's check, not a server
 *    guarantee: Auth accepts a change from any session under 24 hours old. It is
 *    also the recent sign-in `secure_password_change` asks for; an editor's session is usually
 *    older than its 24 hours. The browser now holds this new session, and the one it held before
 *    is ended in Auth at once (`endSession`), so a refusal in step 2 or 3 leaves no session behind.
 * 2. With an authenticator: the code, verified with the account's own factor, which raises the new
 *    session to `aal2` (app/auth/password/TotpCodeForm.tsx).
 * 3. The update. Auth then ends every other session of the account; this browser stays signed in.
 *
 * A refusal is said under the field it is about, anything else for the whole form (outcome.ts); the
 * field is emptied and takes the focus. Each password field has a "Sýna lykilorð" button
 * (ui/PasswordField.tsx). The new password's rules are Auth's alone (spec §4.4; decision 113.8): the
 * help says the minimum, and Auth enforces it.
 * As the sign-in form: disabled until hydrated, a POST, and one attempt at a time.
 */
export function ChangePasswordForm({ email, hasAuthenticator, onChanged, onCancel, onForgot }: Props) {
  const [failure, setFailure] = useState<ChangePasswordFailure | null>(null);
  const [changed, setChanged] = useState(false);
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();
  const running = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    running.current = true;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setPending(true);
    setFailure(null);
    setChanged(false);

    const refused = await change(email, String(fields.get('current') ?? ''), String(fields.get('new') ?? ''), hasAuthenticator ? String(fields.get('code') ?? '') : null);
    if (refused === null) {
      form.reset();
      setChanged(true);
      setPending(false);
      running.current = false;
      onChanged?.();
      return;
    } else {
      setFailure(refused);
      const field = refused.field === null ? null : form.elements.namedItem(refused.field);
      if (field instanceof HTMLInputElement) {
        field.value = '';
        field.focus();
      }
    }
    setPending(false);
    running.current = false;
  }

  const errorOf = (field: keyof typeof FIELD_IDS) => (failure?.field === field ? failure.message : undefined);
  const help = { new: t.password.help, code: t.account.codeHelp };
  return (
    <form method="post" onSubmit={submit} className="acct-form">
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <PasswordField
        id={FIELD_IDS.current}
        name="current"
        label={t.account.currentPassword}
        autoComplete="current-password"
        error={errorOf('current')}
        labelAside={
          onForgot ? (
            <button type="button" className="lnk" disabled={pending} onClick={onForgot}>
              {t.login.forgotLink}
            </button>
          ) : undefined
        }
      />
      <PasswordField id={FIELD_IDS.new} name="new" label={t.password.label} autoComplete="new-password" help={help.new} error={errorOf('new')} />
      {hasAuthenticator ? (
        <Field label={t.password.codeLabel} htmlFor={FIELD_IDS.code} help={help.code} error={errorOf('code')}>
          <input
            id={FIELD_IDS.code}
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            className="code"
            aria-invalid={errorOf('code') ? true : undefined}
            aria-describedby={describedByOf(FIELD_IDS.code, { help: help.code, error: errorOf('code') })}
          />
        </Field>
      ) : null}
      <div className="acct-act">
        <Button type="submit" variant="ink" disabled={!hydrated || pending}>
          {t.password.submit}
        </Button>
        {onCancel ? (
          <Button disabled={pending} onClick={onCancel}>
            {t.trash.cancel}
          </Button>
        ) : null}
      </div>
      {failure !== null && failure.field === null ? (
        <Notice tone="error" role="alert">
          {failure.message}
        </Notice>
      ) : null}
      {/* Always in the page, so a screen reader hears the message when it arrives. */}
      <div role="status">{changed ? <Notice tone="success">{t.account.changed}</Notice> : null}</div>
    </form>
  );
}

/** Null once Auth has set the new password, else what to say and where. */
async function change(email: string, current: string, next: string, code: string | null): Promise<ChangePasswordFailure | null> {
  // A code that cannot be right is refused before the sign-in, which would make a session for nothing.
  if (code !== null && !CODE.test(code)) return { field: 'code', message: t.password.codeRefused };
  const { auth } = createBrowserEditorClient();
  const previous = await previousAccessToken(auth);
  try {
    const { error } = await auth.signInWithPassword({ email, password: current });
    if (error) return currentPasswordFailure(error);
  } catch (error) {
    return currentPasswordFailure(error);
  }
  await endSession(auth, previous);
  if (code !== null) {
    const message = await verifyTotpCode(code);
    if (message !== null) return { field: message === t.password.codeRefused ? 'code' : null, message };
  }
  try {
    const { error } = await auth.updateUser({ password: next });
    return error ? newPasswordFailure(error) : null;
  } catch (error) {
    return newPasswordFailure(error);
  }
}

type BrowserAuth = ReturnType<typeof createBrowserEditorClient>['auth'];

/** The access token of the session the browser holds before the form signs in, or null. */
async function previousAccessToken(auth: BrowserAuth): Promise<string | null> {
  try {
    return (await auth.getSession()).data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Ends the session the browser held before the sign-in, in Auth, by that session's own token
 * (`/logout`, this session only), so the sign-in never leaves a second session behind, whether the
 * code or the new password is then accepted or refused. The browser already holds the new session;
 * this does not touch it or the cookies. A failure is left alone: that session then ends with the
 * password change, or by itself.
 */
async function endSession(auth: BrowserAuth, accessToken: string | null): Promise<void> {
  if (accessToken === null) return;
  try {
    await auth.admin.signOut(accessToken, 'local');
  } catch {
    // Left to the password change or the session's own end.
  }
}

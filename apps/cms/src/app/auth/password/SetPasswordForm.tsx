'use client';

import { ACCOUNT_NAME_KEY, ACCOUNT_NAME_MAX, normalizeAccountName } from '@litljomi/cms-schema';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { goTo } from '@/app/login/navigate';
import { t } from '@/i18n/is';
import { safeRedirectPath } from '@/lib/auth/routing';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button } from '@/ui/Button';
import { Field, describedByOf } from '@/ui/Field';
import { Notice } from '@/ui/Notice';
import { PasswordField } from '@/ui/PasswordField';
import { useHydrated } from '@/ui/useHydrated';
import { finishPasswordStep } from './actions';
import { setPasswordFailureMessage } from './outcome';
import { TotpCodeForm } from './TotpCodeForm';

type Props = {
  /** The signed-in account's address, for password managers to store the password under. */
  email: string;
  /**
   * The session is `aal1` and the account has a verified TOTP factor (page.tsx): Auth sets the
   * password only once the code has raised the session to `aal2`, so the code is asked first.
   */
  needsCode: boolean;
  /**
   * After an invitation: the name is asked too, before the password, prefilled with `current` when
   * the account already has one. Null after a reset, which asks for the password alone.
   */
  name: { current: string | null } | null;
};

const NAME_ID = 'name';

/**
 * The set-password form (PW-03): the password, after the TOTP code when `needsCode`, and after an
 * invitation the account's name with it. Once the code is verified, the first field takes the focus.
 */
export function SetPasswordForm({ email, needsCode, name }: Props) {
  const [codeVerified, setCodeVerified] = useState(false);
  if (needsCode && !codeVerified) return <TotpCodeForm onVerified={() => setCodeVerified(true)} />;
  return <PasswordForm email={email} focus={needsCode} name={name} />;
}

/**
 * The new password, set from the browser straight with Auth (`updateUser`, the link's session,
 * the publishable key), so the password never reaches the CMS server (spec §4.4; PW-03). Then the
 * step is ended on the server and a full navigation goes where the editor was going. A refusal or
 * failure says so (outcome.ts), clears the field and keeps the editor here.
 *
 * As the sign-in form: disabled until hydrated, a POST, and one attempt at a time. If the password
 * was set but the step could not be ended, the next attempt only ends the step.
 */
function PasswordForm({ email, focus, name }: { email: string; focus: boolean; name: Props['name'] }) {
  const [failure, setFailure] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();
  const running = useRef(false);
  const saved = useRef(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focus) (name ? nameField : field).current?.focus();
  }, [focus, name]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    running.current = true;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get('password') ?? '');
    // After an invitation the name is required, normalised as it is kept; refused before Auth is asked.
    const fullName = name ? normalizeAccountName(fields.get('name')) : null;
    if (name && fullName === null) {
      setNameError(t.account.nameRequired);
      nameField.current?.focus();
      running.current = false;
      return;
    }
    setNameError(null);
    setPending(true);
    setFailure(null);

    const message = saved.current ? null : await save(password, fullName);
    if (message === null) {
      saved.current = true;
      const to = await finish();
      if (to !== null) {
        // The button stays disabled while the browser leaves the page.
        goTo(to);
        return;
      }
    } else {
      const field = form.elements.namedItem('password');
      if (field instanceof HTMLInputElement) field.value = '';
    }
    setFailure(message ?? t.password.failed);
    setPending(false);
    running.current = false;
  }

  const help = t.password.help;
  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3.5">
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      {name ? (
        <Field label={t.account.name} htmlFor={NAME_ID} help={t.account.nameHelp} error={nameError ?? undefined}>
          <input
            ref={nameField}
            id={NAME_ID}
            name="name"
            type="text"
            autoComplete="name"
            defaultValue={name.current ?? ''}
            maxLength={ACCOUNT_NAME_MAX}
            aria-required="true"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={describedByOf(NAME_ID, { help: t.account.nameHelp, error: nameError ?? undefined })}
          />
        </Field>
      ) : null}
      <PasswordField id="password" name="password" label={t.password.label} autoComplete="new-password" help={help} inputRef={field} />
      <Button type="submit" variant="ink" className="btn-wide" disabled={!hydrated || pending}>
        {name ? t.password.submitInvite : t.password.submit}
      </Button>
      {failure !== null ? (
        <Notice tone="error" role="alert">
          {failure}
        </Notice>
      ) : null}
    </form>
  );
}

/**
 * Null once Auth has set the password, and the name with it when there is one (one call, the
 * name merged into `user_metadata`), else the message to show.
 */
async function save(password: string, fullName: string | null): Promise<string | null> {
  try {
    const attributes = fullName === null ? { password } : { password, data: { [ACCOUNT_NAME_KEY]: fullName } };
    const { error } = await createBrowserEditorClient().auth.updateUser(attributes);
    return error ? setPasswordFailureMessage(error) : null;
  } catch (error) {
    return setPasswordFailureMessage(error);
  }
}

/** The path to go to once the step is ended, or null if the server could not be reached. */
async function finish(): Promise<string | null> {
  try {
    return safeRedirectPath(await finishPasswordStep());
  } catch {
    return null;
  }
}

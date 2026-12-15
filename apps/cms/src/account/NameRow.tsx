'use client';

import { ACCOUNT_NAME_KEY, ACCOUNT_NAME_MAX, normalizeAccountName } from '@litljomi/cms-schema';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button } from '@/ui/Button';
import { Field, describedByOf } from '@/ui/Field';
import { Notice } from '@/ui/Notice';
import { useHydrated } from '@/ui/useHydrated';

const FIELD_ID = 'account-name';

type Props = {
  /** The account's name as the server read it (`accountNameOf`); null without one. */
  name: string | null;
};

/**
 * The account's „Nafn“ row: the name, or that none is kept, and „Breyta nafni“, which opens the
 * field in place, as the password row does. The name is written from the browser straight to Auth
 * (`user_metadata.full_name`, the session's own account), normalised first (`normalizeAccountName`);
 * then the page is rendered again, so the sidebar and the start page's greeting show it at once.
 * A name is presentation only: nothing reads it for access.
 */
export function NameRow({ name }: Props) {
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const moved = useRef<'form' | 'button' | null>(null);

  useEffect(() => {
    if (moved.current === 'form') field.current?.focus();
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
        <NameForm name={name} inputRef={field} onSaved={() => hide(true)} onCancel={() => hide(false)} />
      ) : (
        <div className="acct-pw">
          <span className={name ? 'srow-v' : 'srow-none'} data-testid="account-name-value">
            {name ?? t.account.nameNone}
          </span>
          <Button ref={opener} onClick={show}>
            {t.account.changeName}
          </Button>
        </div>
      )}
      {/* Always in the page, so a screen reader hears the message when it arrives. */}
      <div role="status" className="acct-status">
        {changed ? <Notice tone="success">{t.account.nameChanged}</Notice> : null}
      </div>
    </>
  );
}

type FormProps = {
  name: string | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onSaved: () => void;
  onCancel: () => void;
};

function NameForm({ name, inputRef, onSaved, onCancel }: FormProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();
  const running = useRef(false);
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    const next = normalizeAccountName(new FormData(event.currentTarget).get('name'));
    if (next === null) {
      setError(t.account.nameRequired);
      inputRef.current?.focus();
      return;
    }
    running.current = true;
    setPending(true);
    setError(null);
    const failed = await saveAccountName(next);
    running.current = false;
    setPending(false);
    if (failed) {
      setError(t.account.nameFailed);
      return;
    }
    // The server renders the page again with the name Auth now holds: the sidebar and greeting with it.
    router.refresh();
    onSaved();
  }

  // The row's heading and help are beside the field, so its label is read but not shown, and the help
  // is not repeated under it.
  return (
    <form method="post" onSubmit={submit} className="acct-form">
      <Field label={t.account.name} htmlFor={FIELD_ID} error={error ?? undefined} labelHidden>
        <input
          ref={inputRef}
          id={FIELD_ID}
          name="name"
          type="text"
          autoComplete="name"
          defaultValue={name ?? ''}
          maxLength={ACCOUNT_NAME_MAX}
          aria-required="true"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedByOf(FIELD_ID, { error: error ?? undefined })}
        />
      </Field>
      <div className="acct-act">
        <Button type="submit" variant="ink" disabled={!hydrated || pending}>
          {t.account.saveName}
        </Button>
        <Button disabled={pending} onClick={onCancel}>
          {t.trash.cancel}
        </Button>
      </div>
    </form>
  );
}

/**
 * Writes the account's name to Auth (`user_metadata`, merged by Auth with the keys already there).
 * True when it failed. The name is already normalised.
 */
export async function saveAccountName(name: string): Promise<boolean> {
  try {
    const { error } = await createBrowserEditorClient().auth.updateUser({ data: { [ACCOUNT_NAME_KEY]: name } });
    return error !== null;
  } catch {
    return true;
  }
}

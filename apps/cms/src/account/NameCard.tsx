'use client';

import { ACCOUNT_NAME_KEY, ACCOUNT_NAME_MAX, normalizeAccountName } from '@litljomi/cms-schema';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button } from '@/ui/Button';
import { Field, describedByOf } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { useHydrated } from '@/ui/useHydrated';
import { Face } from './Face';

const FIELD_ID = 'account-name';

type Props = {
  /** The signed-in account's address, as Auth verifies it: view only. */
  email: string;
  /** The account's name as the server read it (`accountNameOf`); null without one. */
  name: string | null;
};

/**
 * Who is signed in, the account page's first card: the name, or that none is kept, over the address,
 * and „Breyta nafni“, which opens the field in place, as the password row does. The name is written from the browser straight to Auth
 * (`user_metadata.full_name`, the session's own account), normalised first (`normalizeAccountName`);
 * then the page is rendered again, so the sidebar and the start page's greeting show it at once.
 * A name is presentation only: nothing reads it for access.
 */
export function NameCard({ email, name }: Props) {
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
    <section className="card acct-me" aria-label={t.account.name}>
      <Face who="you" name={name} large />
      {open ? (
        <NameForm name={name} inputRef={field} onSaved={() => hide(true)} onCancel={() => hide(false)} />
      ) : (
        <>
          <div className="acct-me-t">
            <h2 className={name ? undefined : 'acct-none'} data-testid="account-name-value">
              {name ?? t.account.nameNone}
            </h2>
            <p data-testid="account-email">{email}</p>
          </div>
          {/* A pencil alone where the card is narrow; the words are still its name. */}
          <Button ref={opener} onClick={show} className="acct-edit">
            <Icon name="pencil" />
            <span>{name ? t.account.changeName : t.account.addName}</span>
          </Button>
        </>
      )}
      {/* Always in the page, so a screen reader hears the message when it arrives. */}
      <div role="status" className="acct-status">
        {changed ? <Notice tone="success">{t.account.nameChanged}</Notice> : null}
      </div>
    </section>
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

  return (
    <form method="post" onSubmit={submit} className="acct-form">
      <Field label={t.account.name} htmlFor={FIELD_ID} help={t.account.nameSeen} error={error ?? undefined}>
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
          aria-describedby={describedByOf(FIELD_ID, { help: t.account.nameSeen, error: error ?? undefined })}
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

'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { describedByOf, Field } from '@/ui/Field';
import { addressWith } from '../address';
import { slugBase } from '../slug';
import type { Addressing } from './use-address';

const a = t.address;

/**
 * The address the entry will have, at the site's line of the publishing controls until the first publication (decision 122.6), where
 * „Afrita slóð“ stands after it. `onChange` opens the question, from the button pressed.
 */
export function AddressLine({ addressing, blocked, onChange }: { addressing: Addressing; blocked: boolean; onChange: (from: HTMLElement) => void }) {
  const { address, busy } = addressing;
  if (address === null) return null;
  return (
    <div className="pub-address" data-testid="address-line">
      <p className="pub-x">
        {address === undefined ? (
          a.notRead
        ) : address.slug === null ? (
          a.none
        ) : (
          <>
            {a.will} <span className="pub-url">{addressWith(address, address.slug)}</span>
          </>
        )}
      </p>
      <span className="pub-share">
        <Button variant="quiet" size="sm" aria-haspopup="dialog" disabled={blocked || busy} onClick={(e) => onChange(e.currentTarget)}>
          {a.change}
        </Button>
      </span>
    </div>
  );
}

/**
 * The question, in its dialog: the last part of the address, with the whole of it as it will be under the field; and the way back to the
 * one that follows the title, where one was chosen. It is read again as it opens, for a colleague may have changed it.
 */
export function AddressQuestion({ addressing, blocked, close, lock }: { addressing: Addressing; blocked: boolean; close: () => void; lock: (locked: boolean) => void }) {
  const id = useId();
  const { address, busy, read } = addressing;
  // Null until something is typed: the field then follows what is read.
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => read(), [read]);
  const value = typed ?? address?.slug ?? '';
  const slug = slugBase(value);
  const run = async (change: () => Promise<string | null>) => {
    if (busy || blocked) return;
    lock(true);
    const refused = await change();
    lock(false);
    if (refused === null) close();
    else setError(refused);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => addressing.choose(value));
  };
  const help = (
    <>
      {address && slug !== '' ? (
        <span className="address-whole" data-testid="address-whole">
          {a.will} <span className="pub-url">{addressWith(address, slug)}</span>
        </span>
      ) : null}
      <span>{a.last}</span>
    </>
  );
  return (
    <form className="dlg-ask" onSubmit={submit} noValidate>
      {address ? (
        <p>
          {address.chosen ? a.chosen : a.follows}
          {address.chosen ? (
            <>
              {' '}
              <button type="button" className="lnk" aria-disabled={busy || blocked || undefined} onClick={() => void run(addressing.giveUp)}>
                {a.automatic}
              </button>
            </>
          ) : null}
        </p>
      ) : (
        // Published since the page was read, or not read.
        <p>{address === null ? a.published : a.notRead}</p>
      )}
      <Field label={a.part} htmlFor={id} required help={help} error={error}>
        <input
          type="text"
          id={id}
          required
          value={value}
          maxLength={500}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          data-autofocus=""
          aria-invalid={error !== null}
          aria-describedby={describedByOf(id, { help, error })}
          onChange={(e) => {
            setTyped(e.target.value);
            setError(null);
          }}
        />
      </Field>
      <div className="dlg-acts">
        <Button onClick={close} disabled={busy}>
          {t.publish.cancel}
        </Button>
        <Button type="submit" variant="ink" aria-disabled={busy || undefined} aria-busy={busy || undefined} disabled={blocked}>
          {a.save}
        </Button>
      </div>
    </form>
  );
}

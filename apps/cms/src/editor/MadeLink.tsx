'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Icon } from '@/ui/Icon';

/** How long „Hlekkur afritaður“ stands in the button after a copy. */
const COPIED_MS = 1600;

type Words = { address: string; copy: string; copied: string; copyFailed: string; done: string };

/**
 * The address of a link just made for somebody without an account, in its dialog: this once, to copy. The field is there for
 * a clipboard that refuses. `children` says so.
 */
export function MadeLink({ address, words, close, testId, children }: { address: string; words: Words; close: () => void; testId: string; children: ReactNode }) {
  const id = useId();
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  useEffect(() => {
    if (copied !== 'yes') return;
    const done = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(done);
  }, [copied]);
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(address);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };
  return (
    <>
      <p role="status">{children}</p>
      <Field label={words.address} htmlFor={id} error={copied === 'failed' ? words.copyFailed : undefined}>
        <input id={id} type="text" readOnly value={address} onFocus={(e) => e.currentTarget.select()} data-testid={testId} />
      </Field>
      <span className="sr-only" aria-live="polite">
        {copied === 'yes' ? words.copied : ''}
      </span>
      <div className="dlg-acts">
        <Button onClick={close}>{words.done}</Button>
        <Button ref={button} variant="ink" onClick={() => void copy()}>
          <Icon name={copied === 'yes' ? 'check' : 'copy'} />
          {copied === 'yes' ? words.copied : words.copy}
        </Button>
      </div>
    </>
  );
}

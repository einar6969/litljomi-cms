'use client';

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { Field, describedByOf } from './Field';
import { Icon } from './Icon';

type Props = {
  id: string;
  name: string;
  label: string;
  autoComplete: 'current-password' | 'new-password';
  help?: ReactNode;
  error?: ReactNode;
  /** The field itself, for a form that moves the focus to it. */
  inputRef?: RefObject<HTMLInputElement | null>;
  /** A link at the end of the label's line (ui/Field.tsx). */
  labelAside?: ReactNode;
};

/**
 * A required password field with a "Sýna lykilorð" button at its end: pressed, the field shows what
 * is typed; pressed again, or when the form is submitted or emptied (a reset), it hides it, so a
 * password is not left readable on the screen while the form is sent or after it has failed. The button is a
 * toggle (`aria-pressed`) with one name, beside the label, never inside it, so it is no part of the
 * field's name. It is a plain button: it never submits the form, and the value stays the browser's
 * (the field is not controlled), so nothing of it is kept in React state.
 */
export function PasswordField({ id, name, label, autoComplete, help, error, inputRef, labelAside }: Props) {
  const [shown, setShown] = useState(false);
  const own = useRef<HTMLInputElement>(null);
  const input = inputRef ?? own;
  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const hide = () => setShown(false);
    form.addEventListener('reset', hide);
    form.addEventListener('submit', hide);
    return () => {
      form.removeEventListener('reset', hide);
      form.removeEventListener('submit', hide);
    };
  }, [input]);
  const toggle = (
    <button type="button" className="icbtn pw-eye" aria-label={t.password.show} title={t.password.show} aria-pressed={shown} aria-controls={id} onClick={() => setShown((was) => !was)}>
      <Icon name={shown ? 'eyeOff' : 'eye'} />
    </button>
  );
  return (
    <Field label={label} htmlFor={id} help={help} error={error} trailing={toggle} labelAside={labelAside}>
      <input
        ref={input}
        id={id}
        name={name}
        type={shown ? 'text' : 'password'}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={describedByOf(id, { help, error })}
      />
    </Field>
  );
}

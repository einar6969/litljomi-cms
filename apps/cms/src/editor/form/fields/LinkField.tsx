'use client';

import { link } from '@litljomi/cms-schema/src/fields/link.ts';
import { useState } from 'react';
import { t } from '@/i18n/is';
import { describedByOf, Field, FieldNotices } from '@/ui/Field';
import { Notice } from '@/ui/Notice';
import { LabelEnd } from '@/ui/LabelEnd';
import { withHelp } from '../FieldGuide';
import type { FieldProps } from '../field-registry';

// The field kind's own rule (https:, http: or mailto: without credentials, or a path on the site
// that starts with one /), so the form and the server cannot disagree. A deep import: the
// package's barrel loads node:crypto, which a browser cannot.
const hrefSchema = link({ label: '' }).draftSchema();

/** The href of a stored link value, or '' for none or an entry link. */
const hrefOf = (value: unknown): string => {
  const href = typeof value === 'object' && value !== null ? (value as { href?: unknown }).href : undefined;
  return typeof href === 'string' ? href : '';
};

const isEntryLink = (value: unknown): boolean => typeof value === 'object' && value !== null && 'entry' in value;

/**
 * A link to an address or to a path on the site, with a help line on how to write a path. The
 * text is saved only while it is valid, so a half-typed one never makes the whole draft invalid.
 * A link to another entry is shown as a notice and left as it is.
 */
export function LinkField({ id, label, required, value, onChange, help: guide, notices }: FieldProps) {
  const [text, setText] = useState(hrefOf(value));
  const [valid, setValid] = useState(true);
  if (isEntryLink(value)) {
    return (
      <div className="fld">
        <span className="lab">{label}</span>
        <Notice role="note">{t.editor.entryLink}</Notice>
        <LabelEnd id={id} />
        {notices ? <FieldNotices id={id} notices={notices} /> : null}
      </div>
    );
  }
  const change = (next: string) => {
    setText(next);
    if (next === '') {
      setValid(true);
      onChange(undefined);
      return;
    }
    const parsed = hrefSchema.safeParse({ href: next });
    setValid(parsed.success);
    if (parsed.success) onChange(parsed.data);
  };
  const help = withHelp(t.editor.linkHelp, guide);
  const error = valid ? null : t.editor.invalidUrl;
  return (
    <Field label={label} htmlFor={id} required={required} help={help} notices={notices} error={error}>
      <input type="text" inputMode="url" id={id} name={id} required={required} value={text} aria-invalid={!valid} aria-describedby={describedByOf(id, { help, notices, error })} onChange={(e) => change(e.target.value)} />
    </Field>
  );
}

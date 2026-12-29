'use client';

import { t } from '@/i18n/is';
import { fromSiteInput, toSiteInput } from '@/lib/icelandic-date';
import { describedByOf, Field } from '@/ui/Field';
import { dayOfDateTime } from '../date-distance';
import { useDateDistance } from '../DateDistance';
import { withHelp } from '../FieldGuide';
import type { FieldProps } from '../field-registry';

/** A stored ISO datetime with offset as the input's value on the site's clock, or '' for none or one it cannot read. */
export function toLocalInput(value: unknown): string {
  return typeof value === 'string' ? toSiteInput(new Date(value)) : '';
}

/**
 * The input's value (`YYYY-MM-DDTHH:MM`, seconds dropped), read on the site's clock, as the ISO
 * datetime with the site's offset that the `datetime` kind stores; undefined for '' or a value it
 * cannot read.
 */
export const fromLocalInput = fromSiteInput;

/**
 * A date and time, entered and shown on the site's clock (WR-07): Icelandic time, wherever the
 * editor's computer is, as the help text says. It is stored with that clock's offset, and a value
 * stored with another offset is shown at the same instant. Under it, the weekday and how far away the
 * day is (WR-08). The value reads the same on the server as in the browser, so both render it.
 */
export function DateTimeField({ id, label, required, value, onChange, help: guide, notices }: FieldProps) {
  const shown = toLocalInput(value);
  const far = useDateDistance(shown === '' ? null : dayOfDateTime(value));
  const help = withHelp(
    <>
      {far}
      <span>{t.editor.datetime.help}</span>
    </>,
    guide,
  );
  // A stored value the input cannot show (not a datetime string) is named in an error.
  const error = value !== undefined && value !== null && shown === '' ? t.editor.invalidStored : null;
  return (
    <Field label={label} htmlFor={id} required={required} help={help} notices={notices} error={error}>
      <input
        type="datetime-local"
        id={id}
        name={id}
        required={required}
        value={shown}
        aria-invalid={error !== null}
        aria-describedby={describedByOf(id, { help, notices, error })}
        onChange={(e) => onChange(fromLocalInput(e.target.value))}
      />
    </Field>
  );
}

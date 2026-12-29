'use client';

// The kind's own bound, so the form and the save cannot disagree. A deep import: the package's
// barrel loads node:crypto, which a browser cannot.
import { draftLimit } from '@litljomi/cms-schema/src/fields/text.ts';
import { describedByOf, Field } from '@/ui/Field';
import { LostText, useLostPaste } from '@/ui/LostText';
import type { FieldProps } from '../field-registry';

/**
 * A text. Its limit (`max`) binds publishing, not typing (WR-03): the input takes more, the field
 * says how much is over, and publishing refuses it. Only the draft's own, far wider bound is hard
 * (`draftLimit`): typing stops there, and a paste that goes past it is cut with what did not fit
 * shown under the field, never silently.
 */
export function TextField({ id, label, required, value, onChange, max, multiline, help, notices }: FieldProps) {
  const text = typeof value === 'string' ? value : '';
  const bound = max === undefined ? undefined : draftLimit(max);
  const change = (next: string) => onChange(next === '' ? undefined : next);
  const paste = useLostPaste(bound, !multiline);
  const common = {
    id,
    name: id,
    value: text,
    required,
    maxLength: bound,
    'aria-describedby': describedByOf(id, { help, notices }),
    onPaste: paste.taking(change),
    onChange: (e: { target: { value: string } }) => change(e.target.value),
  };
  return (
    <Field label={label} htmlFor={id} required={required} help={help} notices={notices} after={<LostText text={paste.lost} onDismiss={paste.forget} testId={`${id}-lost`} />}>
      {multiline ? <textarea {...common} rows={4} /> : <input type="text" {...common} />}
    </Field>
  );
}

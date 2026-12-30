'use client';

import { t } from '@/i18n/is';
import { describedByOf, FieldGroup, FieldNotices, fieldErrorId, fieldHelpId } from '@/ui/Field';
import { LabelEnd } from '@/ui/LabelEnd';
import type { FieldProps } from '../field-registry';

type Choice = { key: string; label: string; value: boolean | undefined };

/**
 * Yes or no (Phase C, Reitir). An optional field is a switch, `role="switch"`, named by the field's
 * label and described by its help: on is yes, off is no. A required field must be answered and
 * `false` (Nei) is an answer, which a switch could not tell apart from unanswered (M2-03): it stays a
 * radio group, Já and Nei, the arrow keys moving between them.
 */
export function BooleanField(props: FieldProps) {
  return props.required ? <YesNo {...props} /> : <Switch {...props} />;
}

function Switch({ id, label, help, notices, value, onChange }: FieldProps) {
  // A stored value that is not a boolean is off, and named in an error until the switch is used.
  const error = value !== undefined && value !== null && typeof value !== 'boolean' ? t.editor.invalidStored : null;
  const on = value === true;
  const labelId = `${id}-label`;
  return (
    <div className="fld">
      <div className="switch-row">
        <span className="switch-text">
          {/* A label for the switch: clicking it toggles the switch too. */}
          <label id={labelId} htmlFor={id} className="lab">
            {label}
          </label>
          <LabelEnd id={id} />
          {help ? (
            <span id={fieldHelpId(id)} className="help">
              {help}
            </span>
          ) : null}
        </span>
        <button
          type="button"
          role="switch"
          id={id}
          className="switch"
          aria-checked={on}
          aria-labelledby={labelId}
          aria-describedby={describedByOf(id, { help, notices, error })}
          onClick={() => onChange(!on)}
        >
          <span aria-hidden="true" />
        </button>
      </div>
      {notices ? <FieldNotices id={id} notices={notices} /> : null}
      {error ? (
        <span id={fieldErrorId(id)} role="alert" className="err">
          {error}
        </span>
      ) : null}
    </div>
  );
}

function YesNo({ id, label, required, help, notices, value, onChange }: FieldProps) {
  const current = typeof value === 'boolean' ? value : undefined;
  // A stored value that is not a boolean selects no choice and is named in an error.
  const error = value !== undefined && value !== null && typeof value !== 'boolean' ? t.editor.invalidStored : null;
  const choices: Choice[] = [
    { key: 'yes', label: t.editor.boolean.yes, value: true },
    { key: 'no', label: t.editor.boolean.no, value: false },
  ];
  return (
    <FieldGroup id={id} label={label} required={required} help={help} notices={notices} error={error} describedBy={describedByOf(id, { help, notices, error })}>
      <div className="seg">
        {choices.map((choice) => (
          <label key={choice.key}>
            <input
              type="radio"
              id={`${id}-${choice.key}`}
              name={id}
              value={choice.key}
              required={required}
              checked={error === null && current === choice.value}
              onChange={() => onChange(choice.value)}
            />
            <span className="seg-text" data-text={choice.label}>
              {choice.label}
            </span>
          </label>
        ))}
      </div>
    </FieldGroup>
  );
}

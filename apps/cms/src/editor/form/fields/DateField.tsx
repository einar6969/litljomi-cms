'use client';

import { describedByOf, Field } from '@/ui/Field';
import { dayOfDate } from '../date-distance';
import { useDateDistance } from '../DateDistance';
import { withHelp } from '../FieldGuide';
import type { FieldProps } from '../field-registry';

/** A day of the calendar, and under it its weekday and how far away it is (WR-08). */
export function DateField({ id, label, required, value, onChange, help: guide, notices }: FieldProps) {
  // The module's help sits with the weekday's line, after it, never in its place.
  const help = withHelp(useDateDistance(dayOfDate(value)), guide);
  return (
    <Field label={label} htmlFor={id} required={required} help={help} notices={notices}>
      <input
        type="date"
        id={id}
        name={id}
        required={required}
        value={typeof value === 'string' ? value : ''}
        aria-describedby={describedByOf(id, { help, notices })}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      />
    </Field>
  );
}

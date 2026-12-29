import { z } from 'zod';
import { definedOnly, displayOf, draftOf, publishOf, type FieldDisplayOptions, type FieldKind } from '../field-kind.ts';

export interface BooleanOptions extends FieldDisplayOptions {
  label: string;
  /** A required boolean must be answered (true or false); `false` counts as a value. */
  required?: boolean;
}

export function boolean(o: BooleanOptions): FieldKind<boolean, boolean> {
  const required = o.required ?? false;
  const base = z.boolean();
  return {
    kind: 'boolean',
    label: o.label,
    required,
    ...displayOf('boolean', o),
    draftSchema: () => draftOf(base),
    publishSchema: () => publishOf(base, required),
    project: (v) => v ?? null,
    tsType: () => 'boolean | null',
    withOptions: (x) => boolean({ ...o, ...definedOnly(x) }),
  };
}

import { defineType, type AnyFieldKind, type ContentType, type TypeSection } from './define-type.ts';
import type { FieldOptionOverrides } from './field-kind.ts';

export interface ExtendOptions {
  label?: string;
  /** A field's label, required flag, `help`, `helpWhen` and `confirmOnCopy`; a rich-text field's own options, and an image's `svg`, too. */
  fieldOverrides?: Partial<Record<string, FieldOptionOverrides>>;
  extraFields?: Record<string, AnyFieldKind>;
  /** The editor's sections for the new type (`TypeDefinition.sections`); without it, the base's. */
  sections?: readonly TypeSection[];
}

/** A new type derived from `base`; `base` itself is never modified. */
export function extendType<F extends Record<string, AnyFieldKind>>(base: ContentType<F>, o: ExtendOptions): ContentType {
  const overrides = o.fieldOverrides ?? {};
  for (const key of Object.keys(overrides)) {
    if (!(key in base.fields)) throw new Error(`extendType: unknown field "${key}"`);
    // Another kind's withOptions would ignore it; refused, so a module never believes it is on.
    for (const [option, kind, called] of [['images', 'richText', 'rich text'], ['documents', 'richText', 'rich text'], ['code', 'richText', 'rich text'], ['tables', 'richText', 'rich text'], ['components', 'richText', 'rich text'], ['svg', 'image', 'an image']] as const) {
      if (overrides[key]?.[option] !== undefined && base.fields[key]?.kind !== kind) {
        throw new Error(`extendType: field "${key}" is not ${called}, so it has no ${option} option`);
      }
    }
  }
  const extra = o.extraFields ?? {};
  for (const key of Object.keys(extra)) {
    if (key in base.fields) throw new Error(`extendType: field "${key}" already exists`);
  }
  const fields: Record<string, AnyFieldKind> = {};
  for (const [key, field] of Object.entries(base.fields)) {
    const override = overrides[key];
    fields[key] = override ? field.withOptions(override) : field;
  }
  return defineType<Record<string, AnyFieldKind>>({
    name: base.name,
    version: base.version,
    label: o.label ?? base.label,
    fields: { ...fields, ...extra },
    preview: base.preview,
    orderBy: base.orderBy,
    transforms: base.transforms,
    ...(o.sections ?? base.sections ? { sections: o.sections ?? base.sections } : {}),
    ...(base.rules ? { rules: base.rules } : {}),
  });
}

import 'server-only';
import type { AnyFieldKind, ContentType, GroupField, ListField, TextField } from '@litljomi/cms-schema';
import type { PreviewField } from '@litljomi/cms-sdk';

/**
 * Where on the previewed page a value of the draft can be led back to its field from (architecture §7.5,
 * SDK 0.5.0). The type says which values are text; the SDK marks exactly the places named here and guesses
 * nothing. A place is keys with `/` between them, and `@<_key>` for a list's item: `cv/@k1/heading`.
 */

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `path`, with positions in lists, as a place in `data`. */
export function placeOf(path: readonly (string | number)[], data: unknown): string {
  const steps: string[] = [];
  let value = data;
  path.forEach((step, i) => {
    value = (value as Record<string | number, unknown> | null | undefined)?.[step];
    if (typeof step === 'number') steps.push(`@${isRecord(value) ? String(value._key) : ''}`);
    else if (step !== 'value' || typeof path[i - 1] !== 'number') steps.push(step);
  });
  return steps.join('/');
}

/**
 * Text a site may compute with instead of showing: an address, an email address, a number, a year, a
 * phone number. Never marked, whatever the field is called.
 */
const COMPUTED = /^(?:[a-z][a-z0-9+.-]*:\S+|www\.\S+|[\d\s()+.,:/–-]+)$/i;
/** Three parts that can't overlap, so a long text is looked through once. */
const EMAIL = /^[^\s@]+@[^\s@]+$/;
const isComputed = (text: string): boolean => COMPUTED.test(text) || (EMAIL.test(text) && text.lastIndexOf('.') > text.indexOf('@'));

/** The places in the projected `data` whose values a visitor reads as text. */
export function textPlaces(type: ContentType, data: Record<string, unknown>): PreviewField[] {
  const out: PreviewField[] = [];
  const visit = (field: AnyFieldKind, value: unknown, path: string): void => {
    switch (field.kind) {
      case 'text':
        if (typeof value === 'string' && value.trim() !== '' && !(field as TextField).format && !isComputed(value.trim())) out.push({ path, label: field.label });
        return;
      case 'richText':
        if (isRecord(value)) out.push({ path, label: field.label });
        return;
      case 'group':
        if (isRecord(value)) for (const [key, inner] of Object.entries<AnyFieldKind>((field as unknown as GroupField).fields)) visit(inner, value[key], `${path}/${key}`);
        return;
      case 'list':
        if (Array.isArray(value)) for (const item of value) if (isRecord(item)) visit((field as unknown as ListField).of as AnyFieldKind, item.value, `${path}/@${String(item._key)}`);
    }
  };
  for (const [key, field] of Object.entries<AnyFieldKind>(type.fields)) visit(field, data[key], key);
  return out;
}

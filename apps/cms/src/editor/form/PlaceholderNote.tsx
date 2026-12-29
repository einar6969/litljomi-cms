'use client';

import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { placeholdersInField } from '../publish/checks';
import type { FieldDescriptor } from './descriptors';

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A list whose items the form shows without a field of their own each: lines, a gallery. Its note names the items. */
const namesItsItems = (field: FieldDescriptor): boolean => field.kind === 'list' && (field.view === 'lines' || field.view === 'gallery');

/**
 * What the note under a field says, or null for none. A text, an image (its alt text) and a video (its
 * title, its still's alt text) say that „XX“ stands in them. A list of lines or of images says in which
 * items, by the names the list gives them („Lína 2“). A rich text says nothing here: it marks each
 * „XX“ where it stands (`placeholder-marks.ts`). A group, and a list of boxes, leave it to their fields.
 */
export function placeholderNote(field: FieldDescriptor, value: unknown): string | null {
  const p = t.publish.placeholder;
  if (namesItsItems(field) && field.of) {
    if (!Array.isArray(value)) return null;
    const of = field.of;
    const names = value.flatMap((item, index) =>
      placeholdersInField(of, isObject(item) ? item.value : undefined) > 0 ? [t.editor.list.item.replace('{label}', () => of.label).replace('{n}', String(index + 1))] : [],
    );
    return names.length > 0 ? p.noteIn.replace('{places}', () => names.join(', ')) : null;
  }
  if (field.kind === 'text' || field.kind === 'image' || field.kind === 'video') return placeholdersInField(field, value) > 0 ? p.note : null;
  return null;
}

/**
 * WR-17 where a field cannot mark „XX“ in its text: one quiet line under it, while one stands there.
 * It says that publishing will ask, and refuses nothing. Not announced as it comes and goes with
 * typing: the question before publishing is what a screen reader meets.
 *
 * (Phase V, increment 3: part A builds one notice for every field. This line is made to move onto
 * it: it is one sentence from `placeholderNote(field, value)`, rendered in two places only,
 * `FieldInput` and the form's title.)
 */
export function PlaceholderNote({ field, value }: { field: FieldDescriptor; value: unknown }) {
  const note = placeholderNote(field, value);
  if (note === null) return null;
  return (
    <p className="help xx-note" data-testid="placeholder-note">
      <Icon name="warning" />
      {note}
    </p>
  );
}

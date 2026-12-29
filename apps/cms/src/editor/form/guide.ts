// Phase V, increment 3 (F1): what guides the editor under a field, computed from what the form
// already holds. Pure: no state, no clock, nothing read. Help is the module's copy; a notice is a
// line that informs and NEVER refuses. Nothing here is part of validation, and nothing here can
// stop a save or a publication: what is refused is the publish validator's to say (§6.1).
import { t } from '@/i18n/is';
import type { FieldNotice } from '@/ui/Field';
import { placeholdersInField } from '../publish/checks';
import type { FieldDescriptor } from './descriptors';
import { looksLikeEmail, looksLikePhone } from './formats';

/** The values of the fields beside a field: the entry's, a group's, a list item's. */
export type Siblings = Readonly<Record<string, unknown>>;
export const NO_SIBLINGS: Siblings = Object.freeze({});

/** „1 stafur“, „21 stafur“, but „11 stafir“: Icelandic takes the singular after a number ending in 1, except 11. */
export const takesSingular = (n: number): boolean => n % 10 === 1 && n % 100 !== 11;

const fill = (s: string, values: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (whole, key: string) => (Object.hasOwn(values, key) ? String(values[key]) : whole));

/**
 * The module's help that applies now: the field's own line, then each conditional line whose
 * sibling holds its value (compared as stored: a select's value, a text, a number, yes or no).
 */
export function helpLines(field: Pick<FieldDescriptor, 'help' | 'helpWhen'>, siblings: Siblings): string[] {
  const lines = field.help ? [field.help] : [];
  for (const line of field.helpWhen ?? []) {
    if (Object.hasOwn(siblings, line.field) && siblings[line.field] === line.equals) lines.push(line.help);
  }
  return lines;
}

/** How many words a text holds: runs of anything but whitespace. */
export const countWords = (text: string): number => (text.trim() === '' ? 0 : text.trim().split(/\s+/).length);

/** How near its limit a text is before its length is shown: the last fifth. */
export const isNearLimit = (length: number, max: number): boolean => length <= max && length >= max - Math.floor(max / 5);

export type LengthMarks = {
  /** In the last fifth before the limit, and at it: „68 af 80“. Null before, and once over (the notice says by how much). */
  count: string | null;
  /** A length to aim for: its words, and how much of it is written (0 to 1). */
  target: { text: string; share: number } | null;
};

/** A text's length against its limit and its target, as quiet text: never a notice. */
export function lengthMarks(field: Pick<FieldDescriptor, 'max' | 'target'>, value: unknown): LengthMarks {
  const text = typeof value === 'string' ? value : '';
  const g = t.editor.guide;
  const count = field.max !== undefined && isNearLimit(text.length, field.max) ? fill(g.near, { n: text.length, max: field.max }) : null;
  let target: LengthMarks['target'] = null;
  if (field.target !== undefined) {
    const words = 'words' in field.target;
    const aim = 'words' in field.target ? field.target.words : field.target.characters;
    const now = words ? countWords(text) : text.length;
    const line = words ? g.targetWords : takesSingular(aim) ? g.targetCharactersOne : g.targetCharactersMany;
    target = { text: fill(line, { n: aim, count: now }), share: Math.min(1, now / aim) };
  }
  return { count, target };
}

/** The notice for a text `length` characters long against a limit of `max`, or null within it. */
export function overLimit(length: number, max: number | undefined): FieldNotice | null {
  if (max === undefined || length <= max) return null;
  const over = length - max;
  const g = t.editor.guide;
  return { code: 'tooLong', text: fill(takesSingular(over) ? g.overOne : g.overMany, { n: over, max }), said: g.overSaid };
}

/** A picture's size in pixels, as the library holds it. */
export type PictureSize = { width: number; height: number };

/** The notice for a picture smaller than its place (MD-13), or null: no minimum, no size known, or large enough. */
export function tooSmall(field: Pick<FieldDescriptor, 'minWidth' | 'minHeight'>, size: PictureSize | null | undefined): FieldNotice | null {
  if (!size) return null;
  const narrow = field.minWidth !== undefined && size.width < field.minWidth;
  const low = field.minHeight !== undefined && size.height < field.minHeight;
  if (!narrow && !low) return null;
  const g = t.editor.guide;
  const values = { width: size.width, height: size.height, minWidth: field.minWidth ?? 0, minHeight: field.minHeight ?? 0 };
  // Both sizes when the field names both, whichever of them the picture lacks.
  const line = field.minWidth !== undefined && field.minHeight !== undefined ? g.smallBoth : narrow ? g.smallWidth : g.smallHeight;
  return { code: 'tooSmall', text: fill(line, values), said: g.smallShort + '.' };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * WR-17 where a field cannot mark „XX“ in its text: the notice while one stands there, or null. It says
 * that publishing will ask, and refuses nothing. A text, an image (its alt text) and a video (its title,
 * its still's alt text) say that it stands in them. A list whose items have no field of their own each
 * (lines, a gallery) says in which, by the names the list gives them („Lína 2“). A rich text has none: it
 * marks each „XX“ where it stands (`placeholder-marks.ts`). A group, and a list of boxes, leave it to
 * their fields.
 */
export function placeholderNotice(field: FieldDescriptor, value: unknown): FieldNotice | null {
  const p = t.publish.placeholder;
  const { of } = field;
  if (field.kind === 'list' && (field.view === 'lines' || field.view === 'gallery') && of) {
    if (!Array.isArray(value)) return null;
    const names = value.flatMap((item, index) => (placeholdersInField(of, isObject(item) ? item.value : undefined) > 0 ? [fill(t.editor.list.item, { label: of.label, n: index + 1 })] : []));
    return names.length > 0 ? { code: 'placeholder', text: fill(p.noteIn, { places: names.join(', ') }) } : null;
  }
  if (field.kind !== 'text' && field.kind !== 'image' && field.kind !== 'video') return null;
  return placeholdersInField(field, value) > 0 ? { code: 'placeholder', text: p.note } : null;
}

/** A date or a date with a time as one instant, for comparing two of a kind; null for anything else. */
function instantOf(value: unknown): number | null {
  if (typeof value !== 'string' || value === '') return null;
  const at = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  return Number.isNaN(at) ? null : at;
}

/** What `fieldNotices` may be told that the form's values do not hold. */
export type Facts = {
  /** The pixel size of the picture an image field holds, once the library has answered. */
  picture?: PictureSize | null;
};

/**
 * A field's notices, from its descriptor, its value and the values beside it: a text over its limit,
 * a value that looks wrong for its format, a date before the one it should follow, a picture too
 * small for its place, „XX“ left in it. Each informs; none refuses. A notice marked `patient` is about something
 * half-typed values always fail (a format), or pass through (the „XX“ of „XXI“), so the form shows it only once the typing has paused.
 */
export function fieldNotices(field: FieldDescriptor, value: unknown, siblings: Siblings = NO_SIBLINGS, facts: Facts = {}): (FieldNotice & { patient?: true })[] {
  const g = t.editor.guide;
  const notices: (FieldNotice & { patient?: true })[] = [];
  if (field.kind === 'text' && typeof value === 'string') {
    const over = overLimit(value.length, field.max);
    if (over) notices.push(over);
    if (value.trim() !== '') {
      if (field.format === 'email' && !looksLikeEmail(value)) notices.push({ code: 'email', text: g.email, patient: true });
      if (field.format === 'phone' && !looksLikePhone(value)) notices.push({ code: 'phone', text: g.phone, patient: true });
    }
  }
  if (field.kind === 'date' || field.kind === 'datetime') {
    const mine = instantOf(value);
    for (const rule of field.rules ?? []) {
      const other = instantOf(siblings[rule.other]);
      if (rule.kind === 'notBefore' && mine !== null && other !== null && mine < other) {
        notices.push({ code: `notBefore:${rule.other}`, text: fill(field.kind === 'date' ? g.notBeforeDate : g.notBeforeTime, { other: rule.otherLabel }) });
      }
    }
  }
  if (field.kind === 'image') {
    const small = tooSmall(field, facts.picture);
    if (small) notices.push(small);
  }
  const placeholder = placeholderNotice(field, value);
  if (placeholder) notices.push({ ...placeholder, patient: true });
  return notices;
}

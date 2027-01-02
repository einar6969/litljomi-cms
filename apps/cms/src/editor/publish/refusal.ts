// R16: a refused publish that says what to fix. The worker records each problem's place and Zod
// code (`publish_requests.error.issues`, `issuesOf`) and each refused reference (`error.refs`);
// this turns them into the fields to name, in the form's order of reading, each with one line in
// our own words. Never the issue's message nor a value (S25): only its code and its place.
import { isSingular } from '../overview';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';
import { anchor, locate, pathNow } from './places';
import { refusedReferences, type PublicationStatusRow, type RefusedReference } from './status';

/** One place the strip links to: a field, or one item of a list field. */
export type RefusedField = {
  /** The top-level field's key: its element is `#field-<key>`. */
  key: string;
  /** The list item's position (from 0) in the version that was refused, when the problem is in one item. */
  item?: number;
  /** The line names the item by its number (an empty item), so it is written again if the item moves. */
  numbered?: true;
  /** The item's own key (`_key`), once the form has placed it: marks and links follow the item. */
  itemKey?: string;
  /** The link's text: the field's label, or a list item's „{label} {n}“. */
  name: string;
  /** What to fix, under the field. */
  line: string;
  /**
   * The id of the control whose text the line says the excess of (`tooLong`), when that is the field's
   * own or a video's title: its notice about the same excess steps aside (`form/FieldGuide`). Not for a
   * text inside a group: the line stands under the group, and the notice says which text it is.
   */
  excess?: string;
  /**
   * In a group: the control inside it that the line is about (its id), so that it alone is marked and not
   * the whole group, and the outermost list item it is in (`_key`). `own`: the control's own notice says it
   * already, so it is not described by the line too.
   */
  at?: { control: string; item?: string; own?: true };
};

export type Issue = { code: string; path: readonly (string | number)[] };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// A reference's location as the database records it: `$."field"[2]."value"…` (status.ts, REF_FIELD).
const REF_FIELD = /^\$\."([A-Za-z0-9_-]{1,64})"(?:\[(\d{1,6})\])?/;
/** The same location as a path: each quoted key and each position in turn. */
const refPath = (path: string): (string | number)[] => [...path.matchAll(/\."([^"]*)"|\[(\d{1,6})\]/g)].map((step) => step[1] ?? Number(step[2]));

const r = () => t.publish.refusal;

function issuesOf(error: Record<string, unknown>): Issue[] {
  if (!Array.isArray(error.issues)) return [];
  return error.issues.flatMap((issue) => {
    if (!isObject(issue) || typeof issue.code !== 'string' || !Array.isArray(issue.path)) return [];
    const path = issue.path.filter((p): p is string | number => typeof p === 'string' || typeof p === 'number');
    return path.length > 0 && typeof path[0] === 'string' ? [{ code: issue.code, path }] : [];
  });
}

/**
 * The field a path ends in, and where in the path it is: through a list's items (`[i, 'value']`)
 * and a group's fields. Stops at the first step the descriptors do not know.
 */
function walk(field: FieldDescriptor, rest: readonly (string | number)[]): { leaf: FieldDescriptor; rest: readonly (string | number)[] } {
  if (field.kind === 'list' && field.of && typeof rest[0] === 'number' && rest[1] === 'value') return walk(field.of, rest.slice(2));
  if (field.kind === 'group' && field.fields && typeof rest[0] === 'string') {
    const inner = field.fields.find((f) => f.key === rest[0]);
    if (inner) return walk(inner, rest.slice(1));
  }
  return { leaf: field, rest };
}

/** What an issue asks of the editor: its line, whether something is missing there, and whether the line says how much a text is over. */
export type Problem = { line: string; missing: boolean; excess?: true };

/** The video title's limit: `MAX_VIDEO_TITLE_LENGTH` of the kind (a deep import would pull the kind's parser in here). */
const VIDEO_TITLE_MAX = 200;

/**
 * „Textinn er of langur“, with by how much while the form still holds a text over the limit (WR-03):
 * the excess is counted from the form's own value now, never from the refusal, so it is never a
 * figure the editor has already fixed. Not inside a list: an item may have moved since the refusal,
 * and the list's own notice names each line that is over.
 */
function tooLong(issue: Issue, max: number | undefined, data: Record<string, unknown> | undefined): Problem {
  const excess = excessOf(issue, max, data);
  return excess === null ? { line: r().tooLong, missing: false } : { line: excess, missing: false, excess: true };
}

/** The line with the excess, or null when it cannot be said. */
function excessOf(issue: Issue, max: number | undefined, data: Record<string, unknown> | undefined): string | null {
  if (max === undefined || data === undefined || issue.path.some((step) => typeof step === 'number')) return null;
  let value: unknown = data;
  for (const step of issue.path) value = isObject(value) ? value[step as string] : undefined;
  if (typeof value !== 'string' || value.length <= max) return null;
  const over = value.length - max;
  return (isSingular(over) ? r().tooLongByOne : r().tooLongByMany).replace('{n}', String(over)).replace('{max}', String(max));
}

/**
 * Whether an issue about a text's length is true no more: the form's value there is within the limit
 * now, or gone (WR-03). `asRefused`: the form's values when it first showed the refusal, by which a list
 * item is followed when it moves. Only length is asked again; any other refusal stands until a request
 * answers.
 */
function fits(field: FieldDescriptor, issue: Issue, asRefused: Record<string, unknown>, data: Record<string, unknown>): boolean {
  if (issue.code !== 'too_big') return false;
  const { leaf, rest } = walk(field, issue.path.slice(1));
  const max = leaf.kind === 'text' ? leaf.max : leaf.kind === 'video' && rest[0] === 'title' ? VIDEO_TITLE_MAX : undefined;
  if (max === undefined) return false;
  const steps = anchor(issue.path, asRefused);
  if (steps === null) return false;
  const path = pathNow(steps, data);
  if (path === null) return true;
  let value: unknown = data;
  for (const step of path) value = typeof value === 'object' && value !== null ? (value as Record<string | number, unknown>)[step] : undefined;
  return typeof value !== 'string' || value.length <= max;
}

/**
 * What an issue asks of the editor, from its code, its place and the field it is in: one line, and
 * whether something is missing there (a required field left empty, an empty item, too few items), which
 * the readiness line counts apart from what is there but must be changed (WR-05, `readiness.ts`).
 * `data`: the form's values now, for by how much a text is too long.
 */
export function problemOf(field: FieldDescriptor, issue: Issue, data?: Record<string, unknown>): Problem {
  const missing = (line: string) => ({ line, missing: true });
  const wrong = (line: string) => ({ line, missing: false });
  const rest = issue.path.slice(1);
  // An item a list holds but the editor left empty: `[key, i, 'value']`, its value missing.
  if (isEmptyItem(field, issue)) return missing(r().emptyItem.replace('{n}', String((rest[0] as number) + 1)));
  // The list itself: too few items (a refinement) or too many.
  if (field.kind === 'list' && rest.length === 0) {
    if (issue.code === 'too_big') return wrong(r().tooMany);
    if (issue.code === 'custom' || issue.code === 'too_small' || issue.code === 'invalid_type') {
      const min = Math.max(field.min ?? 0, 1);
      return missing(min === 1 ? r().listMinOne : r().listMinMany.replace('{n}', String(min)));
    }
  }
  const { leaf, rest: inLeaf } = walk(field, rest);
  if (leaf.kind === 'video') {
    const part = inLeaf[0];
    if (part === 'url') return wrong(t.editor.video.unknown);
    if (part === 'title') return issue.code === 'too_big' ? tooLong(issue, VIDEO_TITLE_MAX, data) : issue.code === 'too_small' || issue.code === 'invalid_type' ? missing(r().videoTitle) : wrong(r().generic);
    if (part === 'still') return issue.code === 'invalid_type' ? missing(r().videoStill) : wrong(r().generic);
  }
  // A link's address is refused by its own rule (a custom issue under `href`); a union that fails
  // as a whole may be the address or a link to an entry, so it says nothing more than "check it".
  if (leaf.kind === 'link') return issue.code === 'custom' || inLeaf.includes('href') ? wrong(r().invalidLink) : issue.code === 'invalid_type' ? missing(r().required) : wrong(r().generic);
  // A select refuses a value it doesn't list with a refinement (`custom`).
  if (leaf.kind === 'select' && (issue.code === 'custom' || issue.code === 'invalid_value')) return wrong(r().notAnOption);
  // A table's caption, and a component the module no longer has (`richText`, decision 122.4).
  if (leaf.kind === 'richText' && issue.code === 'custom' && inLeaf[2] === 'attrs') {
    if (inLeaf[3] === 'caption') return missing(r().tableCaption);
    if (inLeaf[3] === 'name') return wrong(r().componentGone);
    if (inLeaf[3] === 'choice') return wrong(r().componentChoice);
  }
  switch (issue.code) {
    case 'invalid_type':
      return missing(r().required);
    case 'too_small':
      return leaf.kind === 'text' ? missing(r().required) : wrong(r().generic);
    case 'too_big':
      if (leaf.kind === 'text') return tooLong(issue, leaf.max, data);
      return wrong(leaf.kind === 'list' ? r().tooMany : leaf.kind === 'richText' ? r().tooLong : r().generic);
    case 'invalid_value':
      return wrong(r().notAnOption);
    default:
      return wrong(r().generic);
  }
}

/** An item a list holds but the editor left empty: `[key, i, 'value']`, its value missing. */
export function isEmptyItem(field: FieldDescriptor, issue: Issue): boolean {
  const rest = issue.path.slice(1);
  return field.kind === 'list' && typeof rest[0] === 'number' && rest.length === 2 && rest[1] === 'value' && issue.code === 'invalid_type';
}

/** A named list item's name and line again, at its position now (from 0). */
export function renumbered(f: RefusedField, label: string, position: number): RefusedField {
  const n = String(position + 1);
  return {
    ...f,
    item: position,
    name: t.editor.list.item.replace('{label}', label).replace('{n}', n),
    ...(f.numbered ? { line: r().emptyItem.replace('{n}', n) } : {}),
  };
}

/** "Tengd verk 2: „Vorhátíð“ er ekki birt." for a refused reference, as the publish refusal has said it. */
export type ReferenceLine = (ref: RefusedReference) => string | null;

/**
 * The fields a refused publish names, once each (a field, or one list item), in the order the form
 * shows them (`order`, the fields' keys). Null when the refusal cannot be told as fields: it names
 * none the form has, or one of its problems is in no field the form has (then a count would leave
 * it out). Today's sentence stands then (an outdated draft, a missing file, no slug). `data`: the
 * form's values now, from which a text that is still too long says by how much, and one that no longer
 * is isn't named (`fits`, with `asRefused`). Empty: each text it named is within its limit now, and
 * nothing it said is left.
 */
export function refusedFields(row: PublicationStatusRow | null, fields: readonly FieldDescriptor[], order: readonly string[], referenceLine: ReferenceLine, data?: Record<string, unknown>, asRefused = data): RefusedField[] | null {
  if (!row || row.status !== 'failed_validation' || !isObject(row.error)) return null;
  const error = row.error;
  if (error.code !== 'invalid_data' && error.code !== 'projection_failed' && error.code !== 'invalid_reference') return null;
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const found = new Map<string, RefusedField>();
  let unplaced = false;
  let settled = false;
  /** Where inside a group a path leads to in the form; nowhere when an item on the way is gone. */
  const inGroup = (path: Issue['path'], own = false): RefusedField['at'] => {
    if (!data || !asRefused || byKey.get(path[0] as string)?.kind !== 'group') return undefined;
    const steps = anchor(path, asRefused);
    const place = steps && locate(fields, steps, data);
    if (!place || place === 'gone') return undefined;
    return { control: place.controlId, ...(place.itemKeys[0] === undefined ? {} : { item: place.itemKeys[0] }), ...(own ? { own: true as const } : {}) };
  };
  const add = (key: string, item: number | undefined, line: string, { numbered = false, excess, at }: { numbered?: boolean; excess?: string | undefined; at?: RefusedField['at'] }) => {
    const field = byKey.get(key);
    if (!field) {
      unplaced = true;
      return;
    }
    // One line per place: the first problem found there, and what is marked is what the line is about.
    const id = item === undefined ? key : `${key}:${item}`;
    if (found.has(id)) return;
    const name = item === undefined ? field.label : t.editor.list.item.replace('{label}', field.label).replace('{n}', String(item + 1));
    found.set(id, { key, ...(item === undefined ? {} : { item }), name, line, ...(numbered ? { numbered: true as const } : {}), ...(excess === undefined ? {} : { excess }), ...(at === undefined ? {} : { at }) });
  };
  const issues = issuesOf(error);
  if (Array.isArray(error.issues) && issues.length < error.issues.length) unplaced = true;
  for (const issue of issues) {
    const key = issue.path[0] as string;
    const field = byKey.get(key);
    if (!field) {
      unplaced = true;
      continue;
    }
    if (data && asRefused && fits(field, issue, asRefused, data)) {
      settled = true;
      continue;
    }
    const item = field.kind === 'list' && typeof issue.path[1] === 'number' ? issue.path[1] : undefined;
    const problem = problemOf(field, issue, data);
    add(key, item, problem.line, { numbered: isEmptyItem(field, issue), excess: problem.excess && field.kind !== 'group' ? `field-${issue.path.join('-')}` : undefined, at: inGroup(issue.path, problem.excess) });
  }
  for (const ref of refusedReferences(error)) {
    const match = REF_FIELD.exec(ref.path);
    const line = match ? referenceLine(ref) : null;
    if (!match || line === null) {
      unplaced = true;
      continue;
    }
    add(match[1]!, match[2] === undefined ? undefined : Number(match[2]), line, { at: inGroup(refPath(ref.path)) });
  }
  if (unplaced) return null;
  if (found.size === 0) return settled ? [] : null;
  const rank = (f: RefusedField) => order.indexOf(f.key);
  return [...found.values()].sort((a, b) => rank(a) - rank(b) || (a.item ?? -1) - (b.item ?? -1));
}

/** „1 reitur þarfnast lagfæringar“, „{n} reitir …“: Icelandic takes the singular after 1, 21, 31… but not 11. */
export function refusalCount(n: number): string {
  return (isSingular(n) ? r().countOne : r().countMany).replace('{n}', String(n));
}

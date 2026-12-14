// R16: a refused publish that says what to fix. The worker records each problem's place and Zod
// code (`publish_requests.error.issues`, `issuesOf`) and each refused reference (`error.refs`);
// this turns them into the fields to name, in the form's order of reading, each with one line in
// our own words. Never the issue's message nor a value (S25): only its code and its place.
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';
import { refusedReferences, type PublicationStatusRow, type RefusedReference } from './status';

/** One place the strip links to: a field, or one item of a list field. */
export type RefusedField = {
  /** The top-level field's key: its element is `#field-<key>`. */
  key: string;
  /** The list item's position (from 0), when the problem is in one item. */
  item?: number;
  /** The link's text: the field's label, or a list item's „{label} {n}“. */
  name: string;
  /** What to fix, under the field. */
  line: string;
};

type Issue = { code: string; path: readonly (string | number)[] };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// A reference's location as the database records it: `$."field"[2]."value"…` (status.ts, REF_FIELD).
const REF_FIELD = /^\$\."([A-Za-z0-9_-]{1,64})"(?:\[(\d{1,6})\])?/;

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

/** One line from an issue's code, its place and the field it is in. */
function lineOf(field: FieldDescriptor, issue: Issue): string {
  const rest = issue.path.slice(1);
  // An item a list holds but the editor left empty: `[key, i, 'value']`, its value missing.
  if (field.kind === 'list' && typeof rest[0] === 'number' && rest.length === 2 && rest[1] === 'value' && issue.code === 'invalid_type') {
    return r().emptyItem.replace('{n}', String(rest[0] + 1));
  }
  // The list itself: too few items (a refinement) or too many.
  if (field.kind === 'list' && rest.length === 0) {
    if (issue.code === 'too_big') return r().tooMany;
    if (issue.code === 'custom' || issue.code === 'too_small' || issue.code === 'invalid_type') {
      const min = Math.max(field.min ?? 0, 1);
      return min === 1 ? r().listMinOne : r().listMinMany.replace('{n}', String(min));
    }
  }
  const { leaf, rest: inLeaf } = walk(field, rest);
  if (leaf.kind === 'video') {
    const part = inLeaf[0];
    if (part === 'url') return t.editor.video.unknown;
    if (part === 'title') return r().videoTitle;
    if (part === 'still') return r().videoStill;
  }
  if (leaf.kind === 'link' && issue.code !== 'invalid_type') return r().invalidLink;
  switch (issue.code) {
    case 'invalid_type':
      return r().required;
    case 'too_small':
      return leaf.kind === 'text' ? r().required : r().generic;
    case 'too_big':
      return leaf.kind === 'list' ? r().tooMany : leaf.kind === 'text' || leaf.kind === 'richText' ? r().tooLong : r().generic;
    case 'invalid_value':
      return r().notAnOption;
    default:
      return r().generic;
  }
}

/** "Tengd verk 2: „Vorhátíð“ er ekki birt." for a refused reference, as the publish refusal has said it. */
export type ReferenceLine = (ref: RefusedReference) => string | null;

/**
 * The fields a refused publish names, once each (a field, or one list item), in the order the form
 * shows them (`order`, the fields' keys). Null when the refusal names no field the form has: then
 * today's sentence stands (an outdated draft, a missing file, no slug, a problem in no known field).
 */
export function refusedFields(row: PublicationStatusRow | null, fields: readonly FieldDescriptor[], order: readonly string[], referenceLine: ReferenceLine): RefusedField[] | null {
  if (!row || row.status !== 'failed_validation' || !isObject(row.error)) return null;
  const error = row.error;
  if (error.code !== 'invalid_data' && error.code !== 'projection_failed' && error.code !== 'invalid_reference') return null;
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const found = new Map<string, RefusedField>();
  const add = (key: string, item: number | undefined, line: string) => {
    const field = byKey.get(key);
    if (!field) return;
    const id = item === undefined ? key : `${key}:${item}`;
    if (found.has(id)) return;
    const name = item === undefined ? field.label : t.editor.list.item.replace('{label}', field.label).replace('{n}', String(item + 1));
    found.set(id, { key, ...(item === undefined ? {} : { item }), name, line });
  };
  for (const issue of issuesOf(error)) {
    const key = issue.path[0] as string;
    const field = byKey.get(key);
    if (!field) continue;
    const item = field.kind === 'list' && typeof issue.path[1] === 'number' ? issue.path[1] : undefined;
    add(key, item, lineOf(field, issue));
  }
  for (const ref of refusedReferences(error)) {
    const match = REF_FIELD.exec(ref.path);
    if (!match) continue;
    const line = referenceLine(ref);
    if (line !== null) add(match[1]!, match[2] === undefined ? undefined : Number(match[2]), line);
  }
  if (found.size === 0) return null;
  const rank = (f: RefusedField) => order.indexOf(f.key);
  return [...found.values()].sort((a, b) => rank(a) - rank(b) || (a.item ?? -1) - (b.item ?? -1));
}

/** „1 reitur þarfnast lagfæringar“, „{n} reitir …“: Icelandic takes the singular after 1, 21, 31… but not 11. */
export function refusalCount(n: number): string {
  const one = n % 10 === 1 && n % 100 !== 11;
  return (one ? r().countOne : r().countMany).replace('{n}', String(n));
}

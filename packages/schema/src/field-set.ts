import type { z } from 'zod';
import type { AnyFieldKind } from './define-type.ts';
import type { FieldRule } from './field-kind.ts';

/**
 * A field key starts with a letter and continues with letters, digits or underscores (no `-`, `.`,
 * `$`, spaces), at most 64 characters: the database refuses longer object keys (decision 29).
 */
const FIELD_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** Names that would reach the prototype chain of the validator shapes and projected records. */
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
/**
 * Names whose plain string the search in entries' text leaves out (`private.extract_text`, §4.3): a
 * rich-text node's `type`, a link's `href` and a video's `url`. A field that stores a plain string
 * under one of them would never be found, so it is refused. A kind that stores an object there (a
 * link named `url`) is fine: only the string directly under the name is left out.
 */
const UNSEARCHED_KEYS = new Set(['type', 'href', 'url']);
const STRING_KINDS = new Set(['text', 'select', 'date', 'datetime']);

function assertFieldKey(where: string, key: string): void {
  if (RESERVED_KEYS.has(key) || !FIELD_KEY.test(key) || key in Object.prototype) {
    throw new Error(`${where}: invalid field key "${key}" (letters, digits and underscores, starting with a letter, at most 64 characters; not a reserved name)`);
  }
}

/**
 * Checks a set of fields as `defineType` and `group` take it: a plain object whose keys are all
 * valid field keys. `where` names the caller in the error message.
 */
export function assertFields(where: string, fields: Record<string, AnyFieldKind>): void {
  // A literal `__proto__:` key in an object literal sets the prototype and is silently dropped.
  const proto: unknown = Object.getPrototypeOf(fields);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error(`${where}: fields must be a plain object (its prototype is not Object.prototype or null; a literal "__proto__" key sets it)`);
  }
  for (const [key, field] of Object.entries(fields)) {
    assertFieldKey(where, key);
    if (UNSEARCHED_KEYS.has(key) && STRING_KINDS.has(field.kind)) {
      throw new Error(`${where}: field "${key}" cannot be a ${field.kind} field: the search in entries' text leaves out a string stored under that name; choose another`);
    }
  }
}

/**
 * The zod shapes of a set of fields: in the draft shape every field is optional and lenient, in
 * the publish shape each field's own publish schema decides. `defineType` and `group` build their
 * object validators from these (`z.object`, so unknown keys are stripped).
 */
export function fieldShapes(fields: Record<string, AnyFieldKind>): { draft: Record<string, z.ZodType>; publish: Record<string, z.ZodType> } {
  const draft: Record<string, z.ZodType> = {};
  const publish: Record<string, z.ZodType> = {};
  for (const [key, field] of Object.entries(fields)) {
    draft[key] = field.draftSchema().optional();
    publish[key] = field.publishSchema();
  }
  return { draft, publish };
}

/** What a conditional line's `equals` must be for each kind of sibling it can read. */
const EQUALS_OF: Record<string, 'string' | 'number' | 'boolean'> = { text: 'string', select: 'string', date: 'string', datetime: 'string', number: 'number', boolean: 'boolean' };

/**
 * Checks what guides the editor across a set of fields, where a type or a group is defined, so a
 * mistyped key fails the module early instead of a line that silently never shows:
 * every conditional help line (`helpWhen`) names another field of the same set, of a kind with one
 * plain value (text, select, number, yes/no, date), and a value that kind can hold (for a select,
 * one of its choices); every rule names two different fields of the set, both dates or both dates
 * with a time. `where` names the caller in the error message.
 */
export function assertGuidance(where: string, fields: Record<string, AnyFieldKind>, rules?: readonly FieldRule[]): void {
  for (const [key, field] of Object.entries(fields)) {
    for (const line of field.helpWhen ?? []) {
      const sibling = Object.hasOwn(fields, line.field) ? (fields[line.field] as AnyFieldKind & { options?: readonly { value: string }[] }) : undefined;
      if (sibling === undefined) throw new Error(`${where}: field "${key}" has help for when "${line.field}" has a value, but "${line.field}" is not a field beside it`);
      if (line.field === key) throw new Error(`${where}: field "${key}" has help that depends on itself`);
      const expected = EQUALS_OF[sibling.kind];
      if (expected === undefined) throw new Error(`${where}: field "${key}" has help that depends on "${line.field}", a ${sibling.kind} field; only a text, select, number, yes/no or date field can be read`);
      if (typeof line.equals !== expected) throw new Error(`${where}: field "${key}" has help for when "${line.field}" equals ${JSON.stringify(line.equals)}, but a ${sibling.kind} field holds a ${expected}`);
      if (sibling.kind === 'select' && !(sibling.options ?? []).some((o) => o.value === line.equals)) throw new Error(`${where}: field "${key}" has help for when "${line.field}" equals ${JSON.stringify(line.equals)}, which is not one of its choices`);
    }
  }
  if (rules === undefined) return;
  if (!Array.isArray(rules)) throw new Error(`${where}: rules must be a list`);
  for (const rule of rules as readonly FieldRule[]) {
    if (rule?.kind !== 'notBefore') throw new Error(`${where}: unknown rule "${String((rule as { kind?: unknown } | null)?.kind)}"`);
    for (const key of [rule.field, rule.other]) {
      if (typeof key !== 'string' || !Object.hasOwn(fields, key)) throw new Error(`${where}: a ${rule.kind} rule names "${String(key)}", which is not a field`);
    }
    if (rule.field === rule.other) throw new Error(`${where}: a ${rule.kind} rule compares "${rule.field}" with itself`);
    const [a, b] = [fields[rule.field]!.kind, fields[rule.other]!.kind];
    if ((a !== 'date' && a !== 'datetime') || a !== b) throw new Error(`${where}: a ${rule.kind} rule needs two date fields or two date-and-time fields ("${rule.field}" is ${a}, "${rule.other}" is ${b})`);
  }
}

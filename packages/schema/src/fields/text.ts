import { z } from 'zod';
import { definedOnly, displayOf, draftOf, publishOf, type FieldDisplayOptions, type FieldKind } from '../field-kind.ts';

/** What a one-line text holds, where the editor can tell a slip: it notifies, it never refuses. */
export type TextFormat = 'email' | 'phone';

/**
 * A length to aim for, where the site's design calls for one: about so many words, or characters. The
 * editor shows it as quiet text with a thin bar; nothing is refused, and nothing is cut.
 */
export type TextTarget = { words: number } | { characters: number };

export interface TextOptions extends FieldDisplayOptions {
  label: string;
  required?: boolean;
  /** The longest text that can be published, in characters. A draft may hold more (`draftLimit`). */
  max?: number;
  multiline?: boolean;
  /** For the editor only: a value that looks wrong gets a notice. One-line texts only. */
  format?: TextFormat;
  /** For the editor only: a length to aim for. */
  target?: TextTarget;
}

export type TextField = FieldKind<string, string> & { max?: number; multiline: boolean; format?: TextFormat; target?: TextTarget };

/**
 * The longest text a draft keeps in a field whose publication limit is `max`: ten times the limit,
 * at least 2,000 characters and at most 100,000 (never less than the limit itself). The limit binds
 * publishing, as "must not be empty" does, so text that is typed or pasted too long is kept, marked
 * and shortened by the editor instead of cut. The bound of its own keeps a draft from growing without
 * end inside the document's size (§4.3: one megabyte).
 */
export function draftLimit(max: number): number {
  return Math.max(max, Math.min(Math.max(max * 10, 2_000), 100_000));
}

const wholeAbove0 = (n: unknown): boolean => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

function assertGuides(o: TextOptions): void {
  if (o.format !== undefined) {
    if (o.format !== 'email' && o.format !== 'phone') throw new Error(`text: unknown format "${String(o.format)}"`);
    if (o.multiline === true) throw new Error('text: a format is for a one-line text');
  }
  if (o.target !== undefined) {
    const { words, characters } = o.target as { words?: unknown; characters?: unknown };
    if ((words === undefined) === (characters === undefined)) throw new Error('text: a target is so many words or so many characters, one of the two');
    if (!wholeAbove0(words ?? characters)) throw new Error('text: a target is a whole number above 0');
  }
}

export function text(o: TextOptions): TextField {
  const required = o.required ?? false;
  const multiline = o.multiline ?? false;
  assertGuides(o);
  // The type and "one line" apply to drafts as well. The length limit and "must not be empty" are
  // for publishing; a draft has the wider bound of its own.
  const shape = (limit: number | undefined) => {
    let s = z.string();
    if (limit !== undefined) s = s.max(limit);
    if (!multiline) s = s.refine((v) => !/[\r\n]/.test(v), 'single line only');
    return s;
  };
  const lenient = shape(o.max === undefined ? undefined : draftLimit(o.max));
  const bounded = shape(o.max);
  const strict = required ? bounded.min(1) : bounded;
  return {
    kind: 'text',
    label: o.label,
    required,
    ...displayOf('text', o),
    max: o.max,
    multiline,
    ...(o.format ? { format: o.format } : {}),
    ...(o.target ? { target: o.target } : {}),
    draftSchema: () => draftOf(lenient),
    publishSchema: () => publishOf(strict, required),
    project: (v) => v ?? null,
    tsType: () => 'string | null',
    withOptions: (x) => text({ ...o, ...definedOnly(x) }),
  };
}

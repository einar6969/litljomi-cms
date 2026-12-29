import { z } from 'zod';
import { definedOnly, displayOf, publishOf, type FieldDisplayOptions, type FieldKind, type FieldOptionOverrides } from '../field-kind.ts';
import { FieldProjectionError } from '../projection.ts';

export interface ListOptions extends FieldDisplayOptions {
  label: string;
  /** A required list needs at least one item on publish. */
  required?: boolean;
  /** Fewest items on publish, inclusive (drafts may hold fewer while the editor fills them in). */
  min?: number;
  /** Most items, inclusive; drafts too. */
  max?: number;
  /**
   * How the editor shows the items. Without it the editor goes by what they are: images as a
   * `gallery`, one-line texts as `lines`, references as `cards` when every type they may lead to has a
   * list picture (`preview.media`), and anything else each in a box of its own. Named where
   * `firstLabel` or `words` goes with it. For the editor only: not in the content, the schema
   * snapshot or the delivery, so it is changed without a version bump.
   * `gallery`: a list of images as a picture gallery. `cards`: a list of references as cards with the
   * entries' pictures, chosen in a visual picker. `lines`: a list of one-line texts as lines.
   */
  view?: ListView;
  /** With `view: 'lines'`: what the first item is on the site („Aðalfyrirsögn“), said beside whichever item is first. */
  firstLabel?: string;
  /**
   * With `view: 'cards'`: what the editor says of the entries chosen, in the module's words
   * („Velja verk“). Without them it speaks of „færsla“.
   */
  words?: ListWords;
  /**
   * What the editor says while the list holds nothing, whole, in the module's words („Engin slagorð
   * enn.“). Without it: „Engin atriði enn.“ For the lists that say so: lines, and items in boxes.
   */
  empty?: string;
}

/** Whole phrases, so that no name is ever declined by the core. */
export interface ListWords {
  choose: string;
  replace: string;
  remove: string;
  search: string;
  none: string;
}

export type ListView = 'gallery' | 'cards' | 'lines';

/** One stored item: a stable `_key` for reordering and the item's value as its field kind stores it (empty only in drafts). */
export type ListItem<T = unknown> = { _key: string; value: T | null };
/** One delivered item: the same `_key` and the projected value (null when it cannot resolve). */
export type ProjectedListItem<P = unknown> = { _key: string; value: P | null };

/** `withOptions` keeps the type, so the editor can read `of`, `min` and `max` after `extendType`. */
export type ListField<T = unknown, P = unknown> = Omit<FieldKind<ListItem<T>[], ProjectedListItem<P>[]>, 'withOptions'> & {
  of: FieldKind<T, P>;
  min?: number;
  max?: number;
  view?: ListView;
  firstLabel?: string;
  words?: ListWords;
  empty?: string;
  withOptions(o: FieldOptionOverrides): ListField<T, P>;
};

/**
 * An item key: 1 to 64 letters, digits, `_` or `-`. It is a value, not an object key, but the same
 * pattern as the database's object keys (decision 29) keeps it readable in paths and logs.
 */
const ITEM_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** A new random item key, for whoever adds an item (the editor). */
export function newItemKey(): string {
  return globalThis.crypto.randomUUID();
}

function assertBound(name: 'min' | 'max', v: number | undefined): void {
  if (v !== undefined && (!Number.isSafeInteger(v) || v < 0)) throw new Error(`list: ${name} must be a whole number of at least 0`);
}

/** The item field each view is for. */
const VIEW_KIND: Record<ListView, string> = { gallery: 'image', cards: 'reference', lines: 'text' };

/** Refuses a view made for items of another kind, early, instead of a form that can't show them. */
function assertView(of: FieldKind<any, any>, o: ListOptions): void {
  if (o.firstLabel !== undefined && o.view !== 'lines') throw new Error("list: firstLabel is only for view 'lines'");
  if (o.words !== undefined && o.view !== 'cards') throw new Error("list: words are only for view 'cards'");
  if (o.words !== undefined && Object.values(o.words).some((word) => typeof word !== 'string' || word.trim() === '')) throw new Error('list: a word is blank');
  if (o.empty !== undefined && (typeof o.empty !== 'string' || o.empty.trim() === '')) throw new Error('list: empty is blank; leave it out instead');
  // An item has no fields beside it: a line that depends on one belongs on a field of a group.
  if (of.helpWhen !== undefined) throw new Error('list: an item field cannot have helpWhen (an item has no sibling fields); put it on a field of a group');
  if (o.view === undefined) return;
  if (!Object.hasOwn(VIEW_KIND, o.view)) throw new Error(`list: unknown view "${String(o.view)}"`);
  if (of.kind !== VIEW_KIND[o.view]) throw new Error(`list: view "${o.view}" is for a list of ${VIEW_KIND[o.view]} fields, not ${of.kind}`);
  if (o.view === 'lines' && (of as { multiline?: boolean }).multiline === true) throw new Error("list: view 'lines' is for one-line texts");
}

function uniqueKeys(items: ReadonlyArray<{ _key: string }>, ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  items.forEach((item, i) => {
    if (seen.has(item._key)) ctx.addIssue({ code: 'custom', message: `duplicate item key "${item._key}"`, path: [i, '_key'], input: item._key });
    seen.add(item._key);
  });
}

/**
 * An ordered list of values of one field kind (spec §5.2), any kind including `group` and `list`.
 * Stored as `[{ _key, value }]`: the `_key` stays with its item when the list is reordered, so the
 * editor and sites can tell items apart; keys are unique within the list. Validation recurses:
 * a draft checks each item's value leniently and `max`; publish checks each value strictly (and
 * refuses an empty item, whatever `of`'s own required flag), `min` and `max`, and a required list
 * must have at least one item. Delivered as `[{ _key, value }]`
 * with each value projected by `of`, so references and images inside lists resolve like top-level
 * ones (null when they cannot), and item order is kept, so reordering changes the content hash.
 */
export function list<T, P>(of: FieldKind<T, P>, o: ListOptions): ListField<T, P> {
  const required = o.required ?? false;
  assertBound('min', o.min);
  assertBound('max', o.max);
  if (o.min !== undefined && o.max !== undefined && o.min > o.max) throw new Error(`list: min (${o.min}) is greater than max (${o.max})`);
  assertView(of, o);
  const items = (value: z.ZodType) => {
    let a = z.array(z.object({ _key: z.string().regex(ITEM_KEY, 'not a valid item key'), value }));
    if (o.max !== undefined) a = a.max(o.max);
    return a.superRefine(uniqueKeys);
  };
  const draftBase = items(of.draftSchema());
  // On publish every item holds a value: an empty item is one the editor has not filled in yet.
  let publishArray = items(of.withOptions({ required: true }).publishSchema());
  const min = Math.max(o.min ?? 0, required ? 1 : 0);
  if (min > 0) publishArray = publishArray.refine((a) => a.length >= min, `needs at least ${min} item${min === 1 ? '' : 's'}`);
  return {
    kind: 'list',
    label: o.label,
    required,
    ...displayOf('list', o),
    of,
    min: o.min,
    max: o.max,
    ...(o.view ? { view: o.view } : {}),
    ...(o.firstLabel ? { firstLabel: o.firstLabel } : {}),
    ...(o.words ? { words: o.words } : {}),
    ...(o.empty ? { empty: o.empty } : {}),
    draftSchema: () => draftBase.nullish() as unknown as z.ZodType<ListItem<T>[] | null | undefined>,
    publishSchema: () => publishOf(publishArray as unknown as z.ZodType<ListItem<T>[]>, required),
    project: (v, ctx) =>
      v == null
        ? null
        : v.map((item, i) => {
            try {
              return { _key: item._key, value: of.project(item.value, ctx) };
            } catch (error) {
              if (!(error instanceof FieldProjectionError)) throw error;
              throw new FieldProjectionError(error.issues.map((x) => ({ ...x, path: [i, 'value', ...x.path] })));
            }
          }),
    tsType: () => `Array<{ _key: string; value: ${of.tsType()} }> | null`,
    withOptions: (x) => list(of, { ...o, ...definedOnly(x) }),
  };
}

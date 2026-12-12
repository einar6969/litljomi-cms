import type { z } from 'zod';
import type { ProjectionContext } from './projection.ts';

export interface FieldOptionOverrides {
  label?: string;
  required?: boolean;
  /** Rich text only: the editor can insert images from the library (`richText`'s `images`). */
  images?: boolean;
  /** Rich text only: the text may link to PDFs of the library (`richText`'s `documents`). */
  documents?: boolean;
  /** Help text the editor shows with the field (`FieldKind.help`). */
  help?: string;
}

export interface FieldKind<TStored, TProjected> {
  kind: string;
  label: string;
  required: boolean;
  /**
   * Help text the editor shows with the field, in the tenant's language: copy, like `label`, so it
   * is neither in the schema snapshot nor in the site's types. Only the image field shows it so far.
   */
  help?: string;
  /** Lenient: types checked, empty allowed. */
  draftSchema(): z.ZodType<TStored | null | undefined>;
  /** Strict: required fields enforced. */
  publishSchema(): z.ZodType<TStored>;
  project(value: TStored | null | undefined, ctx: ProjectionContext): TProjected | null;
  tsType(): string;
  /** Returns a copy with a different label and/or required flag (used by `extendType`). */
  withOptions(o: FieldOptionOverrides): FieldKind<TStored, TProjected>;
}

/**
 * Shared schema plumbing: `base` validates a present value; draft allows null/undefined;
 * publish requires a value when `required`, otherwise allows null/undefined.
 */
export function draftOf<T>(base: z.ZodType<T>): z.ZodType<T | null | undefined> {
  return base.nullish() as z.ZodType<T | null | undefined>;
}

export function publishOf<T>(base: z.ZodType<T>, required: boolean): z.ZodType<T> {
  return (required ? base : base.nullish()) as z.ZodType<T>;
}

export function definedOnly<T extends object>(x: T): Partial<T> {
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as Partial<T>;
}

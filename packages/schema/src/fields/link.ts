import { canonicalHref } from '@litljomi/rich-text';
import { z } from 'zod';
import { definedOnly, displayOf, draftOf, publishOf, type FieldDisplayOptions, type FieldKind } from '../field-kind.ts';
import { refSchema, type Ref } from '../ref.ts';
import { resolveEntry, type EntrySummary } from '../projection.ts';

export interface LinkOptions extends FieldDisplayOptions {
  label: string;
  required?: boolean;
  entryTypes?: string[];
}

export type LinkValue = { href: string } | { entry: Ref<'entry'> };
/** Delivered form: an address or a path on the site keeps its canonical href; entry links carry the target's summary (null when unpublished). */
export type LinkProjected = { href: string } | { entry: EntrySummary | null };
export type LinkField = FieldKind<LinkValue, LinkProjected> & { entryTypes: string[] | undefined };

// The one link rule, shared with rich-text links (packages/rich-text/src/safe-url.ts): an absolute
// https:, http: or mailto: address without credentials, or a path on the site that starts with one
// `/`. A valid href is stored in the canonical form `canonicalHref` gives it.
const HREF_MESSAGE = 'href must be https:, http: or mailto: without credentials, or a path on the site that starts with one /';
const hrefSchema = z.string().transform((s, ctx) => {
  const href = canonicalHref(s);
  if (href !== null) return href;
  ctx.addIssue({ code: 'custom', message: HREF_MESSAGE });
  return z.NEVER;
});

export function link(o: LinkOptions): LinkField {
  const required = o.required ?? false;
  const base = z.union([
    z.strictObject({ href: hrefSchema }),
    z.strictObject({ entry: refSchema('entry') }),
  ]) as unknown as z.ZodType<LinkValue>;
  return {
    kind: 'link',
    label: o.label,
    required,
    ...displayOf('link', o),
    entryTypes: o.entryTypes,
    draftSchema: () => draftOf(base),
    publishSchema: () => publishOf(base, required),
    project: (v, ctx) => {
      if (v == null) return null;
      return 'href' in v ? { href: v.href } : { entry: resolveEntry(ctx, v.entry._ref) };
    },
    tsType: () => '{ href: string } | { entry: EntrySummary | null } | null',
    withOptions: (x) => link({ ...o, ...definedOnly(x) }),
  };
}

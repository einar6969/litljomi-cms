import { SVG_MIME } from '../upload';

/**
 * What a place takes from the library: pictures of pixels (`image`), those and SVGs (`image-svg`, an image
 * field with the `svg` option), SVGs alone (`svg`, what may take an SVG's place), or PDFs.
 */
export const PICK_KINDS = ['image', 'image-svg', 'svg', 'document'] as const;
export type PickKind = (typeof PICK_KINDS)[number];

/** Whether the place takes SVGs, alone or among others. */
export const takesSvg = (kind: PickKind): boolean => kind === 'image-svg' || kind === 'svg';

interface KindQuery<Q> {
  eq(column: string, value: string): Q;
  neq(column: string, value: string): Q;
}

/** Narrows a query on `api.asset_list` to what the place takes. */
export function ofKind<Q extends KindQuery<Q>>(query: Q, kind: PickKind): Q {
  if (kind === 'svg') return query.eq('mime', SVG_MIME);
  const narrowed = query.eq('kind', kind === 'document' ? 'document' : 'image');
  return kind === 'image' ? narrowed.neq('mime', SVG_MIME) : narrowed;
}

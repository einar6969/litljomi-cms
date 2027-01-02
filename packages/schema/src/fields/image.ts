import { z } from 'zod';
import { canonicalUuid } from '@litljomi/rich-text';
import { definedOnly, displayOf, draftOf, publishOf, type FieldDisplayOptions, type FieldKind } from '../field-kind.ts';
import { resolveAsset, type PublicAsset } from '../projection.ts';

export interface ImageOptions extends FieldDisplayOptions {
  label: string;
  required?: boolean;
  /**
   * The shapes the site cuts the image to, the main one first: the editor shows the image in the
   * first one, and all of them beside its focal point. Only for a place where the site crops as the
   * editor then shows it: filled (`object-fit: cover`) around the focal point (the SDK's
   * `focalPosition`). Like `slot`, for the editor only: not in the content, the schema snapshot or
   * the delivery.
   */
  frames?: readonly ImageFrame[];
  /**
   * A fixed place on the site, shown as a card: the page it is on, and what the site shows while the
   * field is empty.
   */
  slot?: ImageSlot;
  /**
   * The smallest picture that looks right in this place, in pixels of the file itself: the widest
   * (and tallest) the site ever draws it, on a dense screen too. A smaller file gets a notice at the
   * field, which informs and never blocks. Measured on the site, as `frames` are: `frames` are shapes,
   * not sizes. For the editor only, as they are.
   */
  minWidth?: number;
  minHeight?: number;
  /**
   * The field also takes SVG files (off by default; decision 122.7): a mark or a logo that is drawn at any
   * size. Like a text's `documents` it is enforced: a field without it refuses an SVG on publish and never
   * delivers one, and a module whose fields never have it can't upload one (`supportsSvg`). `frames`, the
   * focal point and the smallest size mean nothing for an SVG. In the schema snapshot while it is on:
   * taking it off would leave a published SVG out of the site.
   */
  svg?: boolean;
}

/** One shape the site cuts an image to: its name in the editor („Tölva“), its width and its height. */
export interface ImageFrame {
  label: string;
  width: number;
  height: number;
}

export interface ImageSlot {
  /** The page or pages the image is on („Um okkur“). */
  page: string;
  /** What stands there without an image („Myndbandið birtist hér.“), and whether that is a video. */
  empty: string;
  emptyKind?: 'image' | 'video';
  /** The editor's word for removing the image, where what comes back has a name („Nota myndbandið aftur“). */
  remove?: string;
}

export type ImageField = FieldKind<ImageValue, PublicAsset> & { frames?: readonly ImageFrame[]; slot?: ImageSlot; minWidth?: number; minHeight?: number; svg?: true };

/**
 * `{ _ref, _kind: 'asset', alt }`: an asset reference with the alt text for this use (spec §4.3, §5.1).
 * `decorative` marks a use as decoration, so that its empty alt text is an answer and not a gap
 * (decision 116.3). It stays in the CMS: a site receives the empty alt text alone.
 */
export type ImageValue = { _ref: string; _kind: 'asset'; alt: string; decorative?: true };

/** A present image value; the `video` kind's still uses it too. */
export const imageValueSchema: z.ZodType<ImageValue> = z.strictObject({
  _ref: canonicalUuid,
  _kind: z.literal('asset'),
  alt: z.string(),
  decorative: z.literal(true).optional(),
}) as unknown as z.ZodType<ImageValue>;
const base = imageValueSchema;

const blank = (s: unknown): boolean => typeof s !== 'string' || s.trim() === '';

function assertDisplay({ frames, slot, minWidth, minHeight }: ImageOptions): void {
  for (const [name, v] of [['minWidth', minWidth], ['minHeight', minHeight]] as const) {
    if (v !== undefined && !(Number.isSafeInteger(v) && v > 0)) throw new Error(`image: ${name} is a whole number of pixels above 0`);
  }
  if (frames !== undefined) {
    if (frames.length === 0) throw new Error('image: `frames` is empty; leave it out instead');
    for (const f of frames) {
      if (blank(f.label)) throw new Error('image: a frame has no label');
      if (!(f.width > 0 && f.height > 0 && Number.isFinite(f.width / f.height))) throw new Error(`image: frame "${f.label}" needs a width and a height above 0`);
    }
  }
  if (slot !== undefined && (blank(slot.page) || blank(slot.empty))) throw new Error('image: a slot needs its page and what stands there without an image');
}

export function image(o: ImageOptions): ImageField {
  const required = o.required ?? false;
  assertDisplay(o);
  return {
    kind: 'image',
    label: o.label,
    required,
    ...displayOf('image', o),
    ...(o.minWidth ? { minWidth: o.minWidth } : {}),
    ...(o.minHeight ? { minHeight: o.minHeight } : {}),
    ...(o.frames ? { frames: o.frames } : {}),
    ...(o.slot ? { slot: o.slot } : {}),
    // Only when on, so a field without the option is exactly what it was before the option existed.
    ...(o.svg === true ? { svg: true as const } : {}),
    draftSchema: () => draftOf(base),
    publishSchema: () => publishOf(base, required),
    // The use's own alt text replaces the asset's default alt, even when it is empty (an empty alt
    // marks a decorative image on purpose; the asset default is not substituted back). Null when the asset is unknown, is an
    // SVG in a field that takes none, or
    // its URL is not https, nor http on a local stack's own address (see resolveAsset).
    project: (v, ctx) => {
      if (v == null) return null;
      const asset = resolveAsset(ctx, v._ref, o.svg === true);
      return asset === null ? null : { ...asset, alt: v.alt };
    },
    tsType: () => 'PublicAsset | null',
    withOptions: (x) => image({ ...o, ...definedOnly(x) }),
  };
}

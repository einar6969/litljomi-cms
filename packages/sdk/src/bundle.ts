/** Bundle format v1 (spec §7.2). */

export interface Pointer {
  format: 1;
  tenant: string;
  release: number;
  bundle: string;
  generatedAt: string;
}

export interface BundleEntry<T = Record<string, unknown>> {
  id: string;
  revisionId: string;
  contentHash: string;
  slug: string | null;
  title: string | null;
  sortAt: string | null;
  firstPublishedAt: string;
  lastPublishedAt: string;
  schemaVersion: number;
  data: T;
}

export interface Bundle {
  format: 1;
  tenant: string;
  release: number;
  generatedAt: string;
  entries: Record<string, BundleEntry[]>;
  /** Only in what the CMS's preview endpoint answers (spec §7.5), never in a release. */
  preview?: BundlePreview;
}

/** A place in the previewed entry: keys with `/` between them, `@<_key>` for a list's item (`cv/@k1/heading`), and its name in the editor. */
export interface PreviewField {
  path: string;
  label: string;
}

/** What a preview says of itself. What is optional came with SDK 0.5.0 or later: a CMS from before it leaves it out. */
export interface BundlePreview {
  entryId: string;
  draftVersion: number;
  /** Unix seconds. */
  expiresAt: number;
  /** What the bar calls the entry (0.5.2): its title in the draft, or what the CMS calls its type. */
  name?: string;
  /** The entry's page in the CMS. */
  entryUrl?: string;
  /** What publishing asks for and the draft lacks. `text` is what stands on the page in its place. */
  gaps?: (PreviewField & { text: string })[];
  /** The places whose values are text a visitor reads, which `CmsPreview` can lead to the CMS from. */
  fields?: PreviewField[];
  /**
   * What the browser's preview was opened for: the entry's id, or that of a link somebody was sent. Not from the CMS:
   * the client reads it from the token (0.5.1), and `CmsPreview` knows by it a tab that showed another preview.
   */
  openedFor?: string;
}

/** An image's focal point: fractions of its width and height, each in 0..1 from the top left. */
export interface FocalPoint {
  x: number;
  y: number;
}

/**
 * An image field's value in `data` (spec §5.6, §7.1): the public copy with this use's alt text.
 * `focal`, `caption` and `credit` are additive fields of format 1 (spec §7.2): null when the file
 * has none, and absent in a bundle written before each was delivered, so read them as optional.
 * The caption and the credit (photographer or source) are the file's own, the same with every
 * use; the alt text is the use's.
 */
export interface PublicAsset {
  id: string;
  url: string;
  width: number;
  height: number;
  mime: string;
  alt: string;
  focal?: FocalPoint | null;
  caption?: string | null;
  credit?: string | null;
}

/** A referenced entry in `data` (spec §4.3, §7.1); null in place of one that is not published. */
export interface EntrySummary {
  id: string;
  type: string;
  slug: string | null;
  title: string | null;
  path: string | null;
}

/**
 * A video field's value in `data` (spec §5.2, §7.1): a link to a video on YouTube or Vimeo, not a
 * file. `provider` and `id` are read from `url` by the release build; a site embeds the player from
 * them (or links to `url`). `still` is delivered exactly as an image field's value, null when the
 * editor set none. An additive type of format 1 (spec §7.2).
 */
export interface PublicVideo {
  provider: 'youtube' | 'vimeo';
  id: string;
  url: string;
  title: string;
  still: PublicAsset | null;
}

/**
 * A document of the library, such as a PDF: what a document field will deliver. No field gives one yet
 * (a PDF reaches a site as a link in a rich text). `bytes` and `pages` are null when they aren't known.
 */
export interface PublicFile {
  id: string;
  url: string;
  filename: string;
  mime: string;
  bytes: number | null;
  pages: number | null;
}

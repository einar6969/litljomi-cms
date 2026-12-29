// What a comparison with an earlier version is made of (decision 111.2), and the files and entries a
// document names. No I/O and no component, so the server's read (server/compare-revision) and the view
// (VersionComparison) go by the same rules.
import { sameValue } from './conflict';

export type Data = Record<string, unknown>;

/**
 * What became of a file a version names. `gone` only when a read that succeeded has no row of it.
 * `url`: its signed picture, null for a file that isn't an image and for one whose picture can't be
 * shown just now, which is no word on whether the file is there.
 */
export type FileState = { state: 'live'; url: string | null } | { state: 'trashed'; url: string | null; purgeAfter: string } | { state: 'gone' };

export type EntryState = { state: 'live'; title: string | null } | { state: 'trashed'; title: string | null; purgeAfter: string } | { state: 'gone' };

/** Something earlier beside the draft, each as a save would store it now. */
export type ComparedWithDraft = {
  /** What the restore is bound to: the draft version read here, and the type's schema version. */
  draftVersion: number;
  schemaVersion: number;
  /** The version is of an older schema, and some of its fields are no more: they don't come along. */
  dropsFields: boolean;
  version: Data;
  draft: Data;
  /** By id: every file and entry they name. */
  files: Record<string, FileState>;
  entries: Record<string, EntryState>;
};

/** One version of an entry beside the newest published one and the draft. */
export type Compared = ComparedWithDraft & {
  /** The newest published version; `published`: the entry's publish pointer names it (false: withdrawn). */
  newest: { revisionId: string; published: boolean; data: Data };
};

const isObject = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value);

/** What the form shows as an empty field: absent, null, no text or no items. */
export const isEmpty = (value: unknown): boolean => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

/** Whether two values of a field differ: two empty ones never do. */
export const differs = (a: unknown, b: unknown): boolean => !(isEmpty(a) && isEmpty(b)) && !sameValue(a, b);

/** One use of an image, with the alt text it has there, and its caption where it has one (an image in a text, MD-06). */
export type ImageUse = { id: string; alt: string; caption?: string };

export type Refs = { images: ImageUse[]; documents: string[]; entries: string[] };

/**
 * Every file and entry a value names, in the document's order, repeats included: `{ _ref, _kind }`
 * wherever it stands (§4.3). A file that a text links to is a document, any other an image. Taken from
 * the data itself, never from `revision_refs`, which loses the rows of what is deleted.
 */
export function refsOf(value: unknown): Refs {
  const refs: Refs = { images: [], documents: [], entries: [] };
  // `beside`: what stands beside a reference in the object that holds it: an alt text, and, in the
  // `attrs` of an image in a text only, a caption. `imageAttrs`: `v` is such a node's `attrs`.
  const walk = (v: unknown, beside: { alt?: unknown; caption?: unknown }, linked: boolean, imageAttrs = false): void => {
    if (Array.isArray(v)) {
      for (const item of v) walk(item, {}, linked);
      return;
    }
    if (!isObject(v)) return;
    if (typeof v._ref === 'string') {
      if (v._kind === 'entry') refs.entries.push(v._ref);
      else if (v._kind === 'asset' && linked) refs.documents.push(v._ref);
      else if (v._kind === 'asset') {
        const alt = typeof v.alt === 'string' ? v.alt : typeof beside.alt === 'string' ? beside.alt : '';
        refs.images.push({ id: v._ref, alt, ...(typeof beside.caption === 'string' && beside.caption !== '' ? { caption: beside.caption } : {}) });
      }
      return;
    }
    // An image in a text keeps its alt and its caption beside the reference (`attrs: { asset, alt,
    // caption }`); a link in one names its file in its own `attrs`. Any other object's `caption` is a
    // field of its own, and no picture's.
    for (const child of Object.values(v)) {
      walk(child, { alt: v.alt, ...(imageAttrs ? { caption: v.caption } : {}) }, linked || (v.type === 'link' && child === v.attrs), v.type === 'image' && child === v.attrs);
    }
  };
  walk(value, {}, false);
  return refs;
}

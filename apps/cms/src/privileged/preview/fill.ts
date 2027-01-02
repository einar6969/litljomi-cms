import 'server-only';
import { image, projectEntry, text, type AnyFieldKind, type ContentType, type GroupField, type ImageField, type ListField, type ProjectionContext, type PublicAsset, type RichTextField, type VideoField } from '@litljomi/cms-schema';
import type { BundlePreview } from '@litljomi/cms-sdk';
import { t } from '@/i18n/is';
import { placeOf } from './site-places';

/**
 * An unfinished draft, projected for its preview with its gaps marked (architecture §7.5; decisions
 * 113.2 and 117.8). A gap is a text, a rich text or a picture that publishing requires and the draft
 * lacks, at any depth of groups and lists, a table's caption, and the title and the still that a video which is there lacks.
 * Nothing else is filled: a missing date, number, choice, link, reference or video, and any value that is
 * there and wrong, is refused as publishing refuses it.
 *
 * **The publish validator has the last word.** Each gap gets the least value the validator takes, the
 * whole is validated and projected by `projectEntry`, as a release is, and only then is each of those
 * places, in what was projected, overwritten with its mark. So a draft passes here when the gaps marked
 * are all that publishing has against it.
 *
 * **The marks never exist as a draft.** They are made in the delivered form, and what the validator was
 * given in their place stays inside this file. The worker's code may not import it (eslint.config.mjs), and
 * nothing under `privileged/preview/` writes anything.
 */

type Path = (string | number)[];
type Gap = { path: Path; kind: 'text' | 'richText' | 'image' | 'caption'; label: string; shape: Shape };
type Shape = { width: number; height: number };

const NO_ASSET = '00000000-0000-0000-0000-000000000000';
/** What the validator is given for a gap: valid, and gone from the result once it is projected. */
const STAND_IN = {
  text: '-',
  richText: { type: 'doc', content: [{ type: 'paragraph' }] },
  image: { _ref: NO_ASSET, _kind: 'asset', alt: '' },
} as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNothing = (v: unknown): v is null | undefined => v === null || v === undefined;

const LONG_SIDE = 1600;
const DEFAULT_SHAPE: Shape = { width: 3, height: 2 };
const STILL_FRAMES = [{ label: '16:9', width: 16, height: 9 }];

/**
 * A plain grey picture of the given shape, in the form a site is given its images in. It is an SVG
 * inside its own address, so a site fetches nothing: `next/image` shows a `data:` address as it is, past
 * its optimiser and its list of allowed hosts.
 */
export function greyFrame(alt: string, shape: Shape): PublicAsset {
  const scale = LONG_SIDE / Math.max(shape.width, shape.height);
  const width = Math.max(1, Math.round(shape.width * scale));
  const height = Math.max(1, Math.round(shape.height * scale));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#c9c9c9"/></svg>`;
  return { id: NO_ASSET, url: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, width, height, mime: 'image/svg+xml', alt, focal: null, caption: null, credit: null };
}

/** The words that stand on the page where a gap is. The label is the module's, and only ever text. */
const wordsOf = (gap: Gap): string => t.preview.gap.replace('{reitur}', () => gap.label);

/** The mark of a gap, as a site is given a value of its kind. */
function markOf(gap: Gap): unknown {
  const words = wordsOf(gap);
  if (gap.kind === 'text') return words;
  if (gap.kind === 'image') return greyFrame(words, gap.shape);
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: words }] }] };
}

/**
 * A table with its caption: one that lacks it, which publishing requires, gets the words of the gap
 * themselves. They are a caption the validator takes, and where the table ends up in what is projected
 * can't be told from here, so there is no stand-in to overwrite. Its place is the text it is in.
 */
function captioned(block: unknown, path: Path, gaps: Gap[]): unknown {
  if (!isRecord(block) || block.type !== 'table' || !isRecord(block.attrs) || typeof block.attrs.caption !== 'string' || block.attrs.caption.trim() !== '') return block;
  const gap: Gap = { path, kind: 'caption', label: t.editor.richText.tableCaption, shape: DEFAULT_SHAPE };
  gaps.push(gap);
  return { ...block, attrs: { ...block.attrs, caption: wordsOf(gap) } };
}

/** `value` with a stand-in at each gap, which is added to `gaps`. `label` names the gap: the field's own, or its list's. */
function standIn(field: AnyFieldKind, value: unknown, path: Path, gaps: Gap[], label = field.label): unknown {
  switch (field.kind) {
    case 'text':
    case 'richText':
    case 'image': {
      if (field.kind === 'richText' && (field as RichTextField).tables === true && isRecord(value) && Array.isArray(value.content)) return { ...value, content: value.content.map((block) => captioned(block, path, gaps)) };
      if (!field.required || !(isNothing(value) || (field.kind === 'text' && value === ''))) return value;
      gaps.push({ path, kind: field.kind, label, shape: (field as ImageField).frames?.[0] ?? DEFAULT_SHAPE });
      return STAND_IN[field.kind];
    }
    case 'video': {
      // A video that is there may lack its title, and its still where the field asks for one. Its address can't be marked.
      if (!isRecord(value)) return value;
      const inside: Record<string, AnyFieldKind> = { title: text({ label: t.editor.video.title, required: true }), still: image({ label: t.editor.video.still, required: (field as VideoField).still === 'required', frames: STILL_FRAMES }) };
      return standInFields(inside, value, path, gaps);
    }
    case 'group': {
      const { fields } = field as unknown as GroupField;
      if (isRecord(value)) return standInFields(fields, value, path, gaps);
      if (!isNothing(value) || !field.required) return value;
      // A missing group is filled only when something in it shows that it is missing.
      const inside: Gap[] = [];
      const filled = standInFields(fields, {}, path, inside);
      gaps.push(...inside);
      return inside.length > 0 ? filled : value;
    }
    case 'list': {
      const { of, min } = field as unknown as ListField;
      if (isNothing(value) ? !field.required : !Array.isArray(value)) return value;
      // Every item holds a value on publish, whatever the item's own field says (`list`).
      const item = of.withOptions({ required: true }) as AnyFieldKind;
      const items: unknown[] = ((value ?? []) as unknown[]).map((x, i) => (isRecord(x) ? { ...x, value: standIn(item, x.value, [...path, i, 'value'], gaps) } : x));
      const keys = new Set(items.map((x) => (isRecord(x) ? x._key : undefined)));
      for (let n = 1; items.length < Math.max(min ?? 0, field.required ? 1 : 0); n++) {
        const key = `vantar-${n}`;
        if (keys.has(key)) continue;
        const inside: Gap[] = [];
        const added = standIn(item, null, [...path, items.length, 'value'], inside, label);
        if (inside.length === 0) break;
        gaps.push(...inside);
        items.push({ _key: key, value: added });
      }
      return items;
    }
    default:
      return value;
  }
}

function standInFields(fields: Record<string, AnyFieldKind>, data: Record<string, unknown>, path: Path, gaps: Gap[]): Record<string, unknown> {
  const out = { ...data };
  for (const [key, field] of Object.entries(fields)) out[key] = standIn(field, Object.hasOwn(data, key) ? data[key] : undefined, [...path, key], gaps);
  return out;
}

/** Puts `mark` at `path` in projected data, whose groups and lists have the stored data's own shape. */
function put(data: Record<string, unknown>, path: Path, mark: unknown): void {
  let at = data as Record<string | number, unknown>;
  for (const step of path.slice(0, -1)) at = at[step] as Record<string | number, unknown>;
  at[path.at(-1)!] = mark;
}

export type FilledDraft = {
  /** The entry's title, or the mark of a missing one where its type requires it. */
  title: string | null;
  /** The gaps, for the preview's own response and nothing else (`BundlePreview`). */
  gaps: NonNullable<BundlePreview['gaps']>;
  /**
   * The draft as the site is given it, its gaps marked. Throws what `projectEntry` throws for whatever
   * else publishing refuses: a `ProjectionError` whose issues name it, or a `RangeError` (nested too deep).
   */
  project(ctx: ProjectionContext): Record<string, unknown>;
};

/** `data` is the draft at the type's current version, and is not changed. */
export function fillDraft(type: ContentType, data: unknown): FilledDraft {
  const gaps: Gap[] = [];
  const stored = isRecord(data) ? standInFields(type.fields, data, [], gaps) : data;
  const titleGap = gaps.find((gap) => gap.kind === 'text' && gap.path.length === 1 && gap.path[0] === type.preview.title);
  return {
    title: titleGap ? (markOf(titleGap) as string) : type.queryColumns(data).title,
    gaps: gaps.map((gap) => ({ path: placeOf(gap.path, stored), label: gap.label, text: wordsOf(gap) })),
    project(ctx) {
      const projected = projectEntry(type, stored, ctx);
      for (const gap of gaps) if (gap.kind !== 'caption') put(projected, gap.path, markOf(gap));
      return projected;
    },
  };
}

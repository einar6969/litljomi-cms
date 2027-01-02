// Documents made at random from a seed, for the rules that must hold for every one of them
// (docs/plans/rich-text-options.md, "What always holds").
import type { RichTextBlock, RichTextDoc, RichTextInline, RichTextMark, RichTextTable, RichTextTopBlock } from '../doc-schema.ts';

export type Random = { int(below: number): number; chance(p: number): boolean; pick<T>(from: readonly T[]): T };

/** mulberry32: the same seed gives the same documents everywhere. */
export function random(seed: number): Random {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (below: number) => Math.floor(next() * below);
  return { int, chance: (p) => next() < p, pick: (from) => from[int(from.length)]! };
}

const WORDS = ['brauð', 'opið til 18', 'XX', 'example.is', 'a', ' ', 'þjóð “x” <b>', 'MX 10'];
export const ENTRY = '11111111-1111-4111-8111-111111111111';
export const ASSET = '22222222-2222-4222-8222-222222222222';

const times = <T>(n: number, make: () => T): T[] => Array.from({ length: n }, make);

/** `extras`: with the nodes of decision 122.4. Without, only what every text could hold before it. */
export function generateDoc(r: Random, { extras = false, components = ['chart', 'map'] }: { extras?: boolean; components?: readonly string[] } = {}): RichTextDoc {
  const link = (): RichTextMark =>
    r.pick<RichTextMark>([
      { type: 'link', attrs: { href: 'https://example.is/a' } },
      { type: 'link', attrs: { entry: { _ref: ENTRY, _kind: 'entry' } } },
      { type: 'link', attrs: { asset: { _ref: ASSET, _kind: 'asset' } } },
    ]);
  const text = (): Extract<RichTextInline, { type: 'text' }> => {
    const marks: RichTextMark[] = [];
    if (r.chance(0.2)) marks.push(link());
    if (extras && r.chance(0.3)) marks.push({ type: 'code' });
    else {
      if (r.chance(0.3)) marks.push({ type: 'bold' });
      if (r.chance(0.3)) marks.push({ type: 'italic' });
    }
    return { type: 'text', text: r.pick(WORDS), ...(marks.length > 0 || r.chance(0.1) ? { marks } : {}) };
  };
  const line = (): RichTextInline[] => times(r.int(4), () => (r.chance(0.15) ? { type: 'hardBreak' as const } : text()));
  const block = (depth: number): RichTextBlock => {
    const kind = r.int(depth > 2 ? 3 : 6);
    if (kind === 0) return { type: 'heading', attrs: { level: r.pick([2, 3] as const) }, content: line() };
    if (kind === 1) return { type: 'image', attrs: { asset: { _ref: ASSET, _kind: 'asset' }, alt: r.pick(WORDS), ...(r.chance(0.5) ? { caption: r.pick(WORDS) } : {}) } };
    if (kind === 2) return r.chance(0.2) ? { type: 'paragraph' } : { type: 'paragraph', content: line() };
    const inner = () => times(1 + r.int(2), () => block(depth + 1));
    if (kind === 3) return { type: 'blockquote', content: inner() };
    // The editor's own list items start with a paragraph.
    const items = times(1 + r.int(3), () => ({ type: 'listItem' as const, content: [{ type: 'paragraph' as const, content: line() }, ...(r.chance(0.5) ? inner() : [])] }));
    return kind === 4 ? { type: 'bulletList', content: items } : { type: 'orderedList', attrs: { start: 1 + r.int(4), type: null }, content: items };
  };
  const table = (): RichTextTable => {
    const width = 1 + r.int(4);
    return {
      type: 'table',
      attrs: { caption: r.chance(0.8) ? 'Verðskrá' : '', headingRow: r.chance(0.5), headingColumn: r.chance(0.5) },
      content: times(1 + r.int(4), () => ({ type: 'tableRow' as const, content: times(width, () => (r.chance(0.2) ? { type: 'tableCell' as const } : { type: 'tableCell' as const, content: times(1 + r.int(2), text) })) })),
    };
  };
  const top = (): RichTextTopBlock => {
    if (!extras || r.chance(0.5)) return block(1);
    return r.chance(0.6) ? table() : { type: 'component', attrs: { name: r.pick(components), ...(r.chance(0.5) ? { choice: 'bars' } : {}) } };
  };
  return { type: 'doc', content: times(1 + r.int(5), top) };
}

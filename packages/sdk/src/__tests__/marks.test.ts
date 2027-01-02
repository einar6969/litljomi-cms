import { describe, expect, it } from 'vitest';
import type { Bundle } from '../bundle.ts';
import { FIELD_PATH_MAX, fieldId, markedText, markPreviewTexts, marksIn, withFieldMarks, withoutPreviewMarks } from '../marks.ts';

const ENTRY = '0b5d4c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e';
const OTHER = '1c6e5d2f-3a4b-4c5d-9e8f-0a1b2c3d4e5f';
const URL = 'https://cms.example/t/demo/event/x';
const field = (path: string) => ({ path, label: path });
const record = (id: string, data: Record<string, unknown>) => ({ id, revisionId: 'r', contentHash: `hash-${id}`, slug: 's', title: 'Titill', sortAt: null, firstPublishedAt: '', lastPublishedAt: '', schemaVersion: 1, data });
const bundle = (data: Record<string, unknown>, paths: string[], entryUrl: string | undefined = URL): Bundle => ({
  format: 1, tenant: 'demo', release: 1, generatedAt: '',
  entries: { event: [record(ENTRY, data), record(OTHER, structuredClone(data))] },
  preview: { entryId: ENTRY, draftVersion: 1, expiresAt: 1, ...(entryUrl && { entryUrl }), gaps: [], fields: paths.map(field) },
});
const marked = (data: Record<string, unknown>, paths: string[]) => withFieldMarks(bundle(data, paths)).entries.event![0]!.data;

describe('a mark on a text', () => {
  it('is invisible, names its field, and comes off again', () => {
    const text = markedText('Aðalfundur', 'title');
    expect(text.startsWith('Aðalfundur')).toBe(true);
    expect(text.slice('Aðalfundur'.length)).toMatch(/^[\u200c\u200d]{41}$/);
    expect(marksIn(text)).toEqual([fieldId('title')]);
    expect(withoutPreviewMarks(text)).toBe('Aðalfundur');
  });

  it('stands before the space at the end, so a site that trims or joins texts keeps it and the spaces collapse as before', () => {
    const text = markedText('Sjá ', 'body');
    expect(text.endsWith('\u200c ')).toBe(true);
    expect(marksIn(text.trim())).toEqual([fieldId('body')]);
    expect(withoutPreviewMarks(text)).toBe('Sjá ');
  });

  it.each(['', ' ', '\n\t '])('is never put on a text with nothing to see (%j)', (text) => {
    expect(markedText(text, 'title')).toBe(text);
  });

  it('replaces one that was there already', () => {
    expect(marksIn(markedText(markedText('A', 'a'), 'b'))).toEqual([fieldId('b')]);
  });

  it('leaves an editor\'s own invisible characters alone', () => {
    for (const own of ['👩‍👩‍👧', 'می‌خواهم', 'a\u200c\u200d\u200c\u200cb']) {
      expect(marksIn(own)).toEqual([]);
      expect(withoutPreviewMarks(markedText(own, 'title'))).toBe(own);
    }
  });

  it('is found more than once in one text', () => {
    expect(marksIn(`${markedText('Gata 1', 'a')}, ${markedText('Staður', 'b')}`)).toEqual([fieldId('a'), fieldId('b')]);
  });
});

describe('what a preview marks', () => {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sjá ' }, { type: 'text', text: 'hér', marks: [{ type: 'link', attrs: { href: 'https://example.is/' } }] }, { type: 'hardBreak' }] }, { type: 'image', attrs: { src: 'https://m/x.jpg', alt: 'Mynd', width: 1, height: 1, caption: 'Texti' } }] };

  it('exactly the texts the CMS names, at any depth, and nothing beside them', () => {
    const data = { title: 'Titill', date: '2026-12-01', category: 'talk', link: { href: 'https://example.is/' }, body: doc, cv: [{ _key: 'k1', value: { heading: 'Nám', items: [{ _key: 'i1', value: 'Próf' }] } }] };
    const out = marked(data, ['title', 'body', 'cv/@k1/heading', 'cv/@k1/items/@i1']);
    expect(out).toEqual({
      ...data,
      title: markedText('Titill', 'title'),
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: markedText('Sjá ', 'body') }, { type: 'text', text: markedText('hér', 'body'), marks: doc.content[0]!.content![1]!.marks }, { type: 'hardBreak' }] }, doc.content[1]] },
      cv: [{ _key: 'k1', value: { heading: markedText('Nám', 'cv/@k1/heading'), items: [{ _key: 'i1', value: markedText('Próf', 'cv/@k1/items/@i1') }] } }],
    });
  });

  it('only the previewed entry\'s content: not its title, slug or hash, and no other entry', () => {
    const before = bundle({ title: 'Titill' }, ['title']);
    const [own, other] = withFieldMarks(structuredClone(before)).entries.event!;
    expect({ ...own, data: null }).toEqual({ ...before.entries.event![0], data: null });
    expect(other).toEqual(before.entries.event![1]);
  });

  it('nothing at all in a published bundle, or where the CMS gave no address to open', () => {
    const { preview: _, ...published } = bundle({ title: 'Titill' }, ['title']);
    expect(withFieldMarks(structuredClone(published))).toEqual(published);
    const closed = { ...bundle({ title: 'Titill' }, ['title']), preview: { entryId: ENTRY, draftVersion: 1, expiresAt: 1, fields: [field('title')] } };
    expect(withFieldMarks(structuredClone(closed))).toEqual(closed);
  });

  it.each(['gone', 'title/x', 'cv/@no', 'cv/0', '__proto__/x', 'constructor/name', '', '/', 'n', 'o', 'link'])('a path that leads to no text changes nothing (%s)', (path) => {
    const data = { title: 'Titill', n: 3, o: { a: 'b' }, link: { type: 'x', href: 'https://example.is/' }, cv: [{ _key: 'k1', value: 'x' }] };
    expect(marked(structuredClone(data), [path])).toEqual(data);
  });

  it('a path longer than an address takes is left out', () => {
    const key = 'a'.repeat(FIELD_PATH_MAX + 1);
    expect(marked({ [key]: 'x' }, [key])).toEqual({ [key]: 'x' });
  });
});

it('marks the words of a cell, and never inline code: a name or an address to copy stays what it is', () => {
  const code = { type: 'text', text: '_dmarc.example.is', marks: [{ type: 'link', attrs: { href: 'https://example.is/' } }, { type: 'code' }] };
  const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Settu ' }, code] }, { type: 'table', attrs: { caption: 'Verð', headingRow: false, headingColumn: false }, content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'text', text: 'Nafn' }] }, { type: 'tableCell', content: [code] }] }] }, { type: 'component', attrs: { name: 'map' } }] };
  const entries = { a: [{ id: 'e', data: { body: structuredClone(body) } }] } as never;
  markPreviewTexts(entries, 'e', [{ path: 'body' }]);
  const expected = structuredClone(body);
  (expected.content[0]!.content![0] as { text: string }).text = markedText('Settu ', 'body');
  ((expected.content[1]!.content![0] as { content: { content: { text: string }[] }[] }).content[0]!.content[0]!).text = markedText('Nafn', 'body');
  expect((entries as { a: { data: { body: unknown } }[] }).a[0]!.data.body).toEqual(expected);
});

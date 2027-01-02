// Which addresses of a release are followed, and where each is asked about (links/links-in.ts).
import type { Bundle } from '@litljomi/cms-sdk';
import { richText, type AnyFieldKind, type ProjectionContext } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { modules } from '@/modules/registry';
import { askedAt, linksIn, MAX_ADDRESS_BYTES } from '../links-in';

const OWN = 'https://project.example/storage/v1/object/public/media-public/';
const bundleOf = (entries: Record<string, unknown>): Bundle =>
  ({ format: 1, tenant: 'acme', release: 1, generatedAt: '', entries: { page: Object.entries(entries).map(([id, data]) => ({ id, data })) } }) as unknown as Bundle;
const found = (data: unknown) => [...linksIn(bundleOf({ e1: data }), OWN).keys()];

const FILE = { id: 'f', url: `${OWN}acme/f/skjal.pdf`, width: 1, height: 1, mime: 'application/pdf', alt: '', focal: null, caption: null, credit: null };
const context: ProjectionContext = {
  asset: () => FILE,
  entry: (id) => ({ id, type: 'news', slug: 'x', title: 'X', path: '/frettir/x' }),
};
const REF = '00000000-0000-4000-8000-000000000001';
const linked = (attrs: object) => ({ type: 'text' as const, text: 'x', marks: [{ type: 'bold' as const }, { type: 'link' as const, attrs }] });

describe('linksIn', () => {
  it('finds a link wherever it stands in a text, as the build delivers it', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [linked({ href: 'https://a.example/1' }), { type: 'text', text: 'https://not-a-link.example/' }] },
        { type: 'heading', attrs: { level: 2 }, content: [linked({ href: 'http://a.example/2' })] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [linked({ href: 'https://a.example/3' })] }] }] },
        { type: 'blockquote', content: [{ type: 'paragraph', content: [linked({ href: 'https://a.example/4' })] }] },
        // Decision 122.4: a cell's link is followed as any other; a component has none.
        { type: 'table', attrs: { caption: 'https://not-a-link.example/', headingRow: false, headingColumn: false }, content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [linked({ href: 'https://a.example/5' })] }] }] },
        { type: 'component', attrs: { name: 'map' } },
      ],
    };
    const text = richText({ label: 'Texti', documents: true }).project(doc as never, context);
    expect(found({ text })).toEqual(['http://a.example/2', 'https://a.example/1', 'https://a.example/3', 'https://a.example/4', 'https://a.example/5']);
  });

  it('leaves out what the CMS made itself, a link to an entry or a file, and what no server is asked about', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [linked({ entry: { _ref: REF, _kind: 'entry' } }), linked({ asset: { _ref: REF, _kind: 'asset' } }), linked({ href: '/um-okkur' }), linked({ href: 'mailto:a@a.example' })] }] };
    const text = richText({ label: 'Texti', documents: true }).project(doc as never, context);
    expect(JSON.stringify(text)).toContain('/frettir/x');
    expect(JSON.stringify(text)).toContain('skjal.pdf');
    expect(found({ text, image: { ...FILE, url: 'https://img.example/a.jpg' }, link: { entry: { id: 'x', type: 'news', slug: 'x', title: 'X', path: '/x' } }, words: 'https://b.example/', url: 'https://c.example/' })).toEqual([]);
  });

  it('gives each address once, without its fragment, with every entry it is in', () => {
    const links = linksIn(bundleOf({ e1: { a: { href: 'https://a.example/x#kafli' }, b: { href: 'https://a.example/x' } }, e2: { a: { href: 'https://a.example/x#annar' } }, e3: { a: null } }), OWN);
    expect([...links]).toEqual([['https://a.example/x', ['e1', 'e2']]]);
  });

  it('passes over an address too long to keep, and nothing that is no address breaks it', () => {
    const long = `https://a.example/${'x'.repeat(MAX_ADDRESS_BYTES)}`;
    expect(found({ a: { href: long }, b: { href: 'https://' }, c: { href: 5 }, d: { href: `https://a.example/${'x'.repeat(MAX_ADDRESS_BYTES - 18)}` } })).toHaveLength(1);
  });

  it('survives a document nested very deep', () => {
    let deep: unknown = { href: 'https://a.example/' };
    for (let i = 0; i < 50_000; i += 1) deep = [deep];
    expect(found({ deep })).toEqual(['https://a.example/']);
  });
});

/** A value for each field that can hold an address, with one of its own; undefined for the rest. */
function filled(field: AnyFieldKind, next: () => string): { value: unknown; addresses: string[] } | undefined {
  if (field.kind === 'link') {
    const href = `https://link.example/${next()}`;
    return { value: { href }, addresses: [href] };
  }
  if (field.kind === 'video') {
    const url = `https://www.youtube.com/watch?v=${next().padStart(11, 'a')}`;
    return { value: { url, title: 'x', still: null }, addresses: [url] };
  }
  if (field.kind === 'richText') {
    const href = `https://text.example/${next()}`;
    return { value: { type: 'doc', content: [{ type: 'paragraph', content: [linked({ href })] }] }, addresses: [href] };
  }
  if (field.kind === 'list') {
    const items = [0, 1].flatMap((i) => {
      const item = filled((field as unknown as { of: AnyFieldKind }).of, next);
      return item ? [{ item, key: `k${i}` }] : [];
    });
    return items.length === 0 ? undefined : { value: items.map(({ item, key }) => ({ _key: key, value: item.value })), addresses: items.flatMap(({ item }) => item.addresses) };
  }
  if (field.kind === 'group') return filledAll((field as unknown as { fields: Record<string, AnyFieldKind> }).fields, next);
  return undefined;
}
function filledAll(fields: Record<string, AnyFieldKind>, next: () => string) {
  const all = Object.entries(fields).flatMap(([key, field]) => {
    const value = filled(field, next);
    return value ? [[key, value] as const] : [];
  });
  return { value: Object.fromEntries(all.map(([key, { value }]) => [key, value])), addresses: all.flatMap(([, { addresses }]) => addresses) };
}

describe('every module', () => {
  const kinds = new Set(['link', 'video', 'richText', 'list', 'group']);

  it.each(modules.flatMap((m) => m.types.map((type) => [`${m.branding.name}: ${type.name}`, type] as const)))('%s: every link, video and text it can deliver is found', (_name, type) => {
    let n = 0;
    const { value, addresses } = filledAll(type.fields, () => String((n += 1)));
    const data = Object.fromEntries(Object.entries<AnyFieldKind>(type.fields).filter(([, f]) => kinds.has(f.kind)).map(([key, field]) => [key, field.project((value as Record<string, unknown>)[key] as never, context)]));
    expect(found(data).sort()).toEqual([...addresses].sort());
  });

  it('has a link, a video and a text between them, so that the test above tests something', () => {
    const seen = new Set<string>();
    const note = (field: AnyFieldKind): void => {
      seen.add(field.kind);
      if ('of' in field) note(field.of as AnyFieldKind);
      if ('fields' in field) Object.values(field.fields as Record<string, AnyFieldKind>).forEach(note);
    };
    for (const m of modules) for (const type of m.types) Object.values<AnyFieldKind>(type.fields).forEach(note);
    for (const kind of kinds) expect(seen).toContain(kind);
  });
});

describe('askedAt', () => {
  const oembed = (address: string) => {
    const url = new URL(askedAt(address));
    return [`${url.origin}${url.pathname}`, url.searchParams.get('url')];
  };

  it('asks an ordinary address itself', () => {
    for (const address of ['https://a.example/x?y=z', 'https://www.youtube.com/@channel', 'https://vimeo.com/channels/staffpicks', 'https://evil.example/watch?v=dQw4w9WgXcQ']) expect(askedAt(address)).toBe(address);
  });

  it.each(['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://m.youtube.com/embed/dQw4w9WgXcQ'])('asks YouTube about the video at %s', (address) => {
    expect(oembed(address)).toEqual(['https://www.youtube.com/oembed', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ']);
  });

  it('asks Vimeo, with the key of an unlisted video where the address has it', () => {
    expect(oembed('https://vimeo.com/76979871')).toEqual(['https://vimeo.com/api/oembed.json', 'https://vimeo.com/76979871']);
    expect(oembed('https://player.vimeo.com/video/76979871?h=8272103f6e&x=1')).toEqual(['https://vimeo.com/api/oembed.json', 'https://vimeo.com/76979871/8272103f6e']);
    expect(oembed('https://player.vimeo.com/video/76979871?h=../..')).toEqual(['https://vimeo.com/api/oembed.json', 'https://vimeo.com/76979871']);
  });
});

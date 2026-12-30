import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { RichText } from '../render.tsx';
import type { ProjectedBlock, ProjectedInline, ProjectedRichTextDoc } from '../project.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function html(doc: ProjectedRichTextDoc, siteUrls?: readonly string[]): Promise<string> {
  const container = document.createElement('div');
  await act(async () => {
    createRoot(container).render(<RichText doc={doc} siteUrls={siteUrls} />);
  });
  return container.innerHTML;
}

it('escapes text such as <script>', async () => {
  const out = await html({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: '<script>alert(1)</script>' }] }],
  });
  expect(out).toContain('&lt;script&gt;');
  expect(out).not.toContain('<script>');
});

it('maps nodes and marks to elements', async () => {
  const out = await html({
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'H' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'b', marks: [{ type: 'bold' }, { type: 'italic' }] },
          { type: 'hardBreak' },
          { type: 'text', text: 'ext', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
          { type: 'text', text: 'int', marks: [{ type: 'link', attrs: { href: '/frettir/x' } }] },
        ],
      },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'li' }] }] }] },
      { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'q' }] }] },
      { type: 'image', attrs: { src: 'https://m.test/a.jpg', width: 10, height: 20, alt: 'pic', caption: 'cap' } },
    ],
  });
  expect(out).toContain('<h2>H</h2>');
  expect(out).toContain('<strong><em>b</em></strong>');
  expect(out).toContain('<br>');
  expect(out).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">ext</a>');
  expect(out).toContain('<a href="/frettir/x">int</a>');
  expect(out).toContain('<ul><li><p>li</p></li></ul>');
  expect(out).toContain('<blockquote>');
  const img = new DOMParser().parseFromString(out, 'text/html').querySelector('figure > img');
  expect(img?.getAttribute('src')).toBe('https://m.test/a.jpg');
  expect(img?.getAttribute('alt')).toBe('pic');
  expect(img?.getAttribute('width')).toBe('10');
  expect(img?.getAttribute('height')).toBe('20');
  expect(out).toContain('<figcaption>cap</figcaption>');
});

it('adds rel to every external link, whatever the scheme case or stray characters', async () => {
  for (const href of ['https://example.com', 'HTTPS://example.com', 'Mailto:a@b.is', 'ht\ttps://example.com', 'http://a.is']) {
    const out = await html({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 't', marks: [{ type: 'link', attrs: { href } }] }] }],
    });
    expect(out, href).toContain('rel="noopener noreferrer"');
  }
  const internal = await html({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 't', marks: [{ type: 'link', attrs: { href: '/a/b' } }] }] }],
  });
  expect(internal).not.toContain('rel=');
});

it('renders a path on the site as a plain link: no rel, no target', async () => {
  for (const href of ['/verk/ingolfstorg', '/', '/verk?flokkur=x', '/um-okkur#ferlid', '/verk/%C3%B0']) {
    const out = await html({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 't', marks: [{ type: 'link', attrs: { href } }] }] }],
    });
    expect(out, href).toBe(`<p><a href="${href}">t</a></p>`);
  }
  const external = await html({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 't', marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }] }] }],
  });
  expect(external).toBe('<p><a href="https://example.com/" target="_blank" rel="noopener noreferrer">t</a></p>');
});

it('renders an ordered list start as <ol start>', async () => {
  const out = await html({
    type: 'doc',
    content: [
      {
        type: 'orderedList',
        attrs: { start: 3 },
        content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }],
      },
    ],
  });
  expect(out).toContain('<ol start="3">');
});

// The defect of December 2026: whether a link opened in a new tab went by what stood around it. The
// address alone decides, so each address must give one and the same <a> in every block and format.
it('opens a link by its address alone, whatever the block, the marks and the text around it', async () => {
  const cases: [href: string, attributes: string][] = [
    ['https://www.youtube.com/watch?v=x', ' target="_blank" rel="noopener noreferrer"'],
    ['https://example.is/frettir', ' rel="noopener noreferrer"'],
    ['/frettir/x', ''],
    ['mailto:a@b.is', ' rel="noopener noreferrer"'],
  ];
  const paragraph = (content: ProjectedInline[]): ProjectedBlock => ({ type: 'paragraph', content });
  for (const [href, attributes] of cases) {
    const link = { type: 'link' as const, attrs: { href } };
    const t = (...marks: NonNullable<Extract<ProjectedInline, { type: 'text' }>['marks']>): ProjectedInline => ({ type: 'text', text: 'Hér', marks });
    const plain = paragraph([t(link)]);
    const blocks: ProjectedBlock[] = [
      plain,
      paragraph([t(link), { type: 'text', text: ' má sjá' }, { type: 'hardBreak' }]),
      paragraph([t(link, { type: 'bold' }, { type: 'italic' })]),
      paragraph([t({ type: 'bold' }, { type: 'italic' }, link)]),
      { type: 'heading', attrs: { level: 2 }, content: [t(link)] },
      { type: 'heading', attrs: { level: 3 }, content: [t(link)] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [plain] }] },
      { type: 'orderedList', content: [{ type: 'listItem', content: [plain] }] },
      { type: 'blockquote', content: [plain, { type: 'bulletList', content: [{ type: 'listItem', content: [plain] }] }] },
    ];
    for (const b of blocks) {
      const out = await html({ type: 'doc', content: [b] }, ['https://example.is']);
      const opened = out.match(/<a [^>]*>/g) ?? [];
      expect(opened.length, out).toBeGreaterThan(0);
      expect(new Set(opened), out).toEqual(new Set([`<a href="${href}"${attributes}>`]));
    }
  }
});

it('fails at once on a site address that is not a whole one, also in a text without links', () => {
  const doc: ProjectedRichTextDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] };
  expect(() => RichText({ doc, siteUrls: ['example.is'] })).toThrow();
});

it('says what a document is in its link, once, after the last of its words', async () => {
  const doc = (content: ProjectedInline[]): ProjectedRichTextDoc => ({ type: 'doc', content: [{ type: 'paragraph', content }] });
  const link = { type: 'link' as const, attrs: { href: 'https://m.is/a.pdf', file: { bytes: 2_516_582, pages: 18 } } };
  const two = doc([{ type: 'text', text: 'Sjá ' }, { type: 'text', text: 'árs', marks: [link] }, { type: 'text', text: 'skýrslu', marks: [link, { type: 'bold' }] }, { type: 'text', text: '.' }]);
  const div = document.createElement('div');
  const root = createRoot(div);
  const read = async (node: ReactNode) => {
    await act(async () => { root.render(node); });
    return [...div.querySelectorAll('a')].map((a) => a.textContent!.replaceAll('\u00a0', ' '));
  };
  expect(await read(<RichText doc={two} />)).toEqual(['árs', 'skýrslu (PDF, 2,4 MB, 18 síður)']);
  expect(await read(<RichText doc={two} fileFacts={false} />)).toEqual(['árs', 'skýrslu']);
  const other = { type: 'link' as const, attrs: { href: 'https://m.is/b.pdf', file: { bytes: null, pages: 1 } } };
  expect(await read(<RichText doc={doc([{ type: 'text', text: 'A', marks: [link] }, { type: 'text', text: 'B', marks: [other] }])} />)).toEqual(['A (PDF, 2,4 MB, 18 síður)', 'B (PDF, 1 síða)']);
  expect(await read(<RichText doc={doc([{ type: 'text', text: 'A', marks: [link] }, { type: 'hardBreak' }, { type: 'text', text: 'B', marks: [link] }])} />)).toEqual(['A', 'B (PDF, 2,4 MB, 18 síður)']);
  expect(await read(<RichText doc={doc([{ type: 'text', text: 'Vefur', marks: [{ type: 'link', attrs: { href: 'https://m.is/' } }] }])} />)).toEqual(['Vefur']);
});

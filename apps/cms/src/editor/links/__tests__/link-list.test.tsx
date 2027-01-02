// @vitest-environment jsdom
// „Tenglar“ (editor/links/LinkList.tsx): each address once under what is known of it, with its entries.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ListedLink, LinkState } from '@/editor/server/links';
import { t } from '@/i18n/is';

vi.mock('server-only', () => ({}));
vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
const { LinkList, readable } = await import('../LinkList');

const NOW = new Date('2027-01-10T12:00:00Z');
const entry = (id: string, title: string | null = `Færsla ${id}`) => ({ id, type: 'news', title, status: 'published', updated_at: '', slug: null }) as unknown as ListedLink['entries'][number];
const listed = (address: string, state: LinkState, entries = [entry('a')]): ListedLink => ({
  link: { address, state, first_failed_at: state === 'broken' ? '2027-01-03T12:00:00Z' : null, broken_at: state === 'broken' ? '2027-01-04T12:00:00Z' : null, repaired_at: state === 'repaired' ? '2027-01-08T12:00:00Z' : null, last_checked_at: '2027-01-09T12:00:00Z', entry_ids: entries.map((e) => e.id) },
  entries,
});
const render = (links: ListedLink[]) => {
  document.body.innerHTML = renderToStaticMarkup(<LinkList links={links} tenantSlug="acme" structure={[{ type: 'news', label: 'Fréttir' }, { type: 'contact', label: 'Tengiliðaupplýsingar', singleton: true }]} now={NOW} />);
  return [...document.querySelectorAll('section')];
};

describe('LinkList', () => {
  it('has a card for each state that has something, what is broken first', () => {
    expect(render([listed('https://u.example/', 'uncertain'), listed('https://b.example/', 'broken'), listed('https://r.example/', 'repaired')]).map((s) => s.querySelector('h2')!.textContent)).toEqual([t.links.broken.title, t.links.repaired.title, t.links.uncertain.title]);
    expect(render([listed('https://u.example/', 'uncertain')])).toHaveLength(1);
  });

  it('says since when, and what it is of a video', () => {
    const metas = (links: ListedLink[]) => render(links).map((s) => s.querySelector('.links-meta')!.textContent);
    expect(metas([listed('https://b.example/', 'broken'), listed('https://r.example/', 'repaired'), listed('https://u.example/', 'uncertain')])).toEqual(['Hefur ekki virkað síðan 3. janúar', 'Komst í lag 8. janúar', 'Athugað í gær']);
    expect(metas([listed('https://youtu.be/dQw4w9WgXcQ', 'broken')])).toEqual(['Myndbandið hefur ekki fundist síðan 3. janúar']);
  });

  it('opens the address by itself in a new tab, and every entry it is in', () => {
    const [card] = render([listed('https://b.example/x', 'broken', [entry('a'), entry('b', null)])]);
    const [address, ...entries] = [...card!.querySelectorAll('a')];
    expect([address!.getAttribute('href'), address!.target, address!.rel, address!.textContent]).toEqual(['https://b.example/x', '_blank', 'noopener noreferrer', 'b.example/x']);
    expect(entries.map((a) => [a.getAttribute('href'), a.textContent])).toEqual([['/t/acme/news/a', 'Færsla a'], ['/t/acme/news/b', t.entries.untitled]]);
    expect(card!.textContent).toContain(t.links.inMany);
  });

  it('names a single page by its label, not by the first text in it', () => {
    const [card] = render([listed('https://b.example/x', 'broken', [{ ...entry('c', 'a@b.example'), type: 'contact' }])]);
    expect(card!.textContent).toContain('Tengiliðaupplýsingar');
    expect(card!.textContent).not.toContain('a@b.example');
  });
});

it('reads an address as a person writes it, and leaves alone one that hides something', () => {
  expect(readable('https://is.example/wiki/%C3%8Dsland/')).toBe('is.example/wiki/Ísland');
  expect(readable('https://a.example/%E2%80%AEx')).toBe('a.example/%E2%80%AEx');
  expect(readable('https://a.example/100%')).toBe('a.example/100%');
});

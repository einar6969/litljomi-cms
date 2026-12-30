// The dot on an entry somebody else changed (editor/ChangedMark.tsx; decision 117.13): never the only carrier
// of its meaning, and in the table and the cards alike.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { People } from '@/editor/people';
import { t } from '@/i18n/is';
import { ChangedDot, ChangedMark } from '../ChangedMark';
import { EntryCells, type ListRow } from '../EntryCells';
import type { Pictures } from '../EntryThumb';
import { EntryTiles } from '../EntryTiles';

vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../RowActions', () => ({ RowActions: () => null }));

const people: People = { ok: true, you: 'me', people: [{ id: 'birkir', name: 'Birkir Valsson', litljomi: false }], invitations: 0 };
const pictures: Pictures = { of: () => null, failed: () => undefined };
const words = (name: string) => t.people.changes.mark.replace('{name}', name).replace('{when}', 'í gær kl. 16:20');
const row: ListRow = { id: 'e1', href: '/t/acme/news/e1', siteUrl: null, title: 'Bryggjan', statusLabel: 'Á leiðinni', tone: 'pending', updatedAt: '2026-12-29T16:20:00Z', updatedText: 'í gær, 16:20', mark: <ChangedDot name="Birkir" time="í gær kl. 16:20" /> };

describe('the mark on a changed entry', () => {
  it('says who and when, for a pointer and for a screen reader', async () => {
    const html = renderToStaticMarkup(await ChangedMark({ peoplePromise: Promise.resolve(people), id: 'birkir', time: 'í gær kl. 16:20' }));
    expect(html).toContain('title="Birkir Valsson breytti í gær kl. 16:20"');
    expect(html).toMatch(new RegExp(`<span class="sr-only"> ${words('Birkir Valsson')}</span>`));
  });

  it('says only when, and names nobody, where the names could not be read', async () => {
    const html = renderToStaticMarkup(await ChangedMark({ peoplePromise: Promise.resolve({ ok: false }), id: 'birkir', time: 'í gær kl. 16:20' }));
    expect(html).toContain('title="Síðast breytt í gær kl. 16:20"');
    expect(html).not.toContain(t.home.otherEditor);
  });

  it('stands after the title in the table and in the cards, and only where given', () => {
    const table = (r: ListRow) => renderToStaticMarkup(<table><tbody><tr><EntryCells row={r} fieldLabels={{}} pictures={pictures} /></tr></tbody></table>);
    const tiles = (r: ListRow) => renderToStaticMarkup(<EntryTiles view="cards" rows={[r]} pictures={pictures} icon="file" moves={null} />);
    for (const html of [table(row), tiles(row)]) expect(html).toMatch(/Bryggjan(<!-- -->)?\u00a0(<!-- -->)?<span class="changed-dot"/);
    for (const html of [table({ ...row, mark: undefined }), tiles({ ...row, mark: undefined })]) expect(html).not.toContain('changed-dot');
  });
});

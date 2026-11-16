import { describe, expect, it } from 'vitest';
import { entryHref, entryKey, entrySiteUrl, isEntryId } from '../entry-url';

const ID = 'f36cb95f-66d5-4a4f-8529-395baa2f1897';
const PUBLISHED = '2026-11-16T10:00:00Z';

// Einar, 2026-11-16: a slug URL for a published, live entry (its slug is locked at first publish),
// the id for every other entry.
describe('entryKey', () => {
  it('is the slug of an entry published once and not archived', () => {
    expect(entryKey({ id: ID, slug: 'jolakvedja-2016', first_published_at: PUBLISHED, archived_at: null })).toBe('jolakvedja-2016');
  });

  it('is the id of a draft never published, whose slug can still change', () => {
    expect(entryKey({ id: ID, slug: 'jolakvedja-2016', first_published_at: null, archived_at: null })).toBe(ID);
  });

  it('is the id of an archived entry, whose slug another entry may take', () => {
    expect(entryKey({ id: ID, slug: 'jolakvedja-2016', first_published_at: PUBLISHED, archived_at: PUBLISHED })).toBe(ID);
  });

  it('is the id of an entry without a slug, or when only the id is known', () => {
    expect(entryKey({ id: ID, slug: null, first_published_at: PUBLISHED, archived_at: null })).toBe(ID);
    expect(entryKey({ id: ID })).toBe(ID);
  });

  it('is the id when the slug has the shape of an id, which a URL would read as one', () => {
    expect(entryKey({ id: ID, slug: '00000000-0000-4000-8000-000000000000', first_published_at: PUBLISHED, archived_at: null })).toBe(ID);
  });
});

describe('entryHref', () => {
  it('is /t/<tenant>/<type>/<key>', () => {
    expect(entryHref('dld', 'news', { id: ID, slug: 'jolakvedja-2016', first_published_at: PUBLISHED, archived_at: null })).toBe('/t/dld/news/jolakvedja-2016');
    expect(entryHref('dld', 'news', { id: ID })).toBe(`/t/dld/news/${ID}`);
  });
});

describe('isEntryId', () => {
  it('tells an id from a slug', () => {
    expect(isEntryId(ID)).toBe(true);
    expect(isEntryId(ID.toUpperCase())).toBe(true);
    expect(isEntryId('jolakvedja-2016')).toBe(false);
    expect(isEntryId(`${ID}x`)).toBe(false);
  });
});

describe('entrySiteUrl', () => {
  const page = { id: 'a', type: 'project', slug: 'gardur', sort_at: null, status: 'published', archived_at: null };
  const path = (e: { slug: string | null }) => `/verk/${e.slug}`;

  it("is the site's URL with the type's path for an entry on the site", () => {
    expect(entrySiteUrl('https://site.example', path, page)).toBe('https://site.example/verk/gardur');
    expect(entrySiteUrl('https://site.example/', path, { ...page, status: 'changed' })).toBe('https://site.example/verk/gardur');
  });

  it('is null for an entry not on the site, a type without a page, or no usable site', () => {
    expect(entrySiteUrl('https://site.example', path, { ...page, status: 'draft' })).toBeNull();
    expect(entrySiteUrl('https://site.example', path, { ...page, archived_at: '2026-11-16T00:00:00Z' })).toBeNull();
    expect(entrySiteUrl('https://site.example', undefined, page)).toBeNull();
    expect(entrySiteUrl(null, path, page)).toBeNull();
  });

  it('is null when the path leaves the site or is not a path', () => {
    expect(entrySiteUrl('https://site.example', () => '//evil.example/x', page)).toBeNull();
    expect(entrySiteUrl('https://site.example', () => 'https://evil.example/x', page)).toBeNull();
    expect(entrySiteUrl('https://site.example', () => 'verk/x', page)).toBeNull();
    expect(
      entrySiteUrl('https://site.example', () => {
        throw new Error('no slug');
      }, page),
    ).toBeNull();
  });
});

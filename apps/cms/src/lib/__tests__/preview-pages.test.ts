import { describe, expect, it } from 'vitest';
import type { ModuleManifest, SiteIntegration } from '@litljomi/cms-schema';
import { safePreviewPath } from '@litljomi/cms-sdk';
import { getModule } from '@/modules/registry';
import { previewPages, previewSlug, temporarySlug, withPreviewed } from '../preview-pages';

const ID = '0b5d4c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e';
const pages = (tenant: string, type: string, slug: string | null = null) => previewPages(getModule(tenant)!, { id: ID, type, slug, sortAt: null }, null);
const withSite = (site: Partial<SiteIntegration>) => previewPages({ types: [], site: { thing: { checks: () => [], ...site } } } as unknown as ModuleManifest, { id: ID, type: 'thing', slug: 'x', sortAt: null }, null);

describe('previewPages', () => {
  it("DLD's „Stakar myndir“, which have no page of their own: the home page first, then Um okkur", () => {
    expect(pages('dld', 'site-images')).toEqual(['/', '/um-okkur']);
  });

  it("an entry's own page first, then the pages it shares", () => {
    expect(pages('dld', 'project', 'gardur')).toEqual(['/verk/gardur', '/verk']);
    expect(pages('demo', 'event', 'tonleikar')).toEqual(['/events/tonleikar', '/events']);
  });

  it('none for a type the site shows nowhere, an unknown one or an inherited name', () => {
    for (const type of ['site-info', 'nope', 'constructor']) expect(pages('demo', type)).toEqual([]);
  });

  it("a temporary address for an entry without one, only where its own page needs it", () => {
    expect(pages('demo', 'event')).toEqual([`/events/${temporarySlug(ID)}`, '/events']);
    expect(previewSlug(getModule('demo')!, { id: ID, type: 'event', slug: 'x' })).toBe('x');
    expect(previewSlug(getModule('demo')!, { id: ID, type: 'partner', slug: null })).toBeNull();
  });

  it("every type with a page, in every client's module, takes the temporary address, and it is a path on the site", () => {
    let own = 0;
    for (const tenant of ['demo', 'dld', 'labak', 'tort'])
      for (const type of getModule(tenant)!.types) {
        const all = pages(tenant, type.name);
        for (const path of all) expect(safePreviewPath(path)).toBe(path);
        if (!getModule(tenant)!.site[type.name]?.path) continue;
        own++;
        expect(all[0]).toMatch(new RegExp(`/${temporarySlug(ID)}$`));
      }
    expect(own).toBeGreaterThan(3);
  });

  // What the editor's page offers beside „Forskoða“ stays right though the address changes while the form is open.
  it("no page after the first has the entry's address in it", () => {
    for (const tenant of ['demo', 'dld', 'labak', 'tort'])
      for (const type of getModule(tenant)!.types) expect(pages(tenant, type.name, 'annad').slice(1)).toEqual(pages(tenant, type.name).slice(1));
  });

  it('the previewed entry takes its place among the others, or stands first in a hand-ordered list while it is not published', () => {
    const list = [{ id: 'a', n: 1 }, { id: 'b', n: 1 }];
    expect(withPreviewed(list, { id: 'a', n: 2 }, true)).toEqual([{ id: 'a', n: 2 }, { id: 'b', n: 1 }]);
    expect(withPreviewed(list, { id: 'c', n: 2 }, true).map((e) => e.id)).toEqual(['c', 'a', 'b']);
    // Its date places it, so where it stands before that says nothing.
    expect(withPreviewed(list, { id: 'c', n: 2 }, false).map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(list).toEqual([{ id: 'a', n: 1 }, { id: 'b', n: 1 }]);
  });

  it('only pages the entry is on, only paths on the site itself, each once', () => {
    expect(withSite({ checks: () => [{ path: '/gone', expect: 'absent' }, { path: '//evil.example', expect: 'present' }, { path: '/a', expect: 'present' }, { path: '/a', expect: 'present' }] })).toEqual(['/a']);
  });

  it('a module that throws names no page, and takes none of the others with it', () => {
    const boom = () => {
      throw new Error('no');
    };
    expect(withSite({ path: boom, checks: () => [{ path: '/a', expect: 'present' }] })).toEqual(['/a']);
    expect(withSite({ path: () => '/x', checks: boom })).toEqual(['/x']);
  });
});

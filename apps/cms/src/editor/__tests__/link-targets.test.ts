// WR-02: a link in a text may lead only to an entry of a type with a page of its own on the site. A
// link to any other type would publish, and the build would take it off the words with nothing said.
import { defineType, richText, text, list, group, type ModuleManifest } from '@litljomi/cms-schema';
import { describe, expect, it, vi } from 'vitest';

const modules = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/modules/registry', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/registry')>();
  return { ...original, getModule: (slug: string) => (slug === 'fixture' ? modules.current : original.getModule(slug)) };
});

const { linkableTypes } = await import('../server/site-link');
const { describeFields } = await import('../form/descriptors');
const { modules: registered } = await import('@/modules/registry');

const path = (e: { slug: string | null }) => `/x/${e.slug}`;
const checks = () => [];

describe('linkableTypes', () => {
  it('is the types whose site integration has a path, in its order, and no other', () => {
    modules.current = { site: { article: { path, checks }, staff: { checks }, home: { checks }, project: { path, checks } } } as unknown as ModuleManifest;
    expect(linkableTypes('fixture')).toEqual(['article', 'project']);
  });

  it('is empty for a module whose types have no page of their own, and for a tenant with no module', () => {
    modules.current = { site: { home: { checks }, staff: { checks } } } as unknown as ModuleManifest;
    expect(linkableTypes('fixture')).toEqual([]);
    expect(linkableTypes('no-such-tenant')).toEqual([]);
  });

  it('never names more types than the entries\' route reads at once', () => {
    modules.current = { site: Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`type-${i}`, { path, checks }])) } as unknown as ModuleManifest;
    expect(linkableTypes('fixture')).toHaveLength(20);
  });

  // Every module there is: a single page (a singleton with no path) and a type shown only on a shared
  // page are never offered, and what is offered is exactly what `entrySiteLink` finds an address for.
  it('for each real module, names exactly its types with a path, and none of its single pages without one', () => {
    expect(registered.length).toBeGreaterThan(0);
    for (const manifest of registered) {
      const slug = manifest.tenant;
      const linkable = linkableTypes(slug);
      for (const type of manifest.types) expect(linkable.includes(type.name), `${slug}.${type.name}`).toBe(typeof manifest.site[type.name]?.path === 'function');
      for (const name of linkable) expect(manifest.types.some((type) => type.name === name), `${slug}.${name}`).toBe(true);
    }
  });
});

describe('describeFields', () => {
  const type = defineType({
    name: 'article',
    label: 'Grein',
    version: 1,
    orderBy: 'title',
    preview: { title: 'title' },
    fields: {
      title: text({ label: 'Titill', required: true }),
      body: richText({ label: 'Texti' }),
      parts: list(richText({ label: 'Hluti' }), { label: 'Hlutar' }),
      aside: group({ label: 'Til hliðar', fields: { note: richText({ label: 'Athugasemd' }), name: text({ label: 'Nafn' }) } }),
    },
  });
  const byKey = (fields: ReturnType<typeof describeFields>) => Object.fromEntries(fields.map((field) => [field.key, field]));

  it('tells every rich text, also in a list and in a group, which types a link may lead to; no other field', () => {
    const fields = byKey(describeFields(type, () => false, ['article', 'project']));
    expect(fields.body!.links).toEqual(['article', 'project']);
    expect(fields.parts!.of!.links).toEqual(['article', 'project']);
    expect(fields.aside!.fields!.find((field) => field.key === 'note')!.links).toEqual(['article', 'project']);
    expect(fields.title).not.toHaveProperty('links');
    expect(fields.parts).not.toHaveProperty('links');
    expect(fields.aside!.fields!.find((field) => field.key === 'name')).not.toHaveProperty('links');
  });

  it('says nothing of links where no type has a page of its own: the field is described as before', () => {
    expect(byKey(describeFields(type, () => false, [])).body).not.toHaveProperty('links');
    expect(byKey(describeFields(type)).body).not.toHaveProperty('links');
  });
});

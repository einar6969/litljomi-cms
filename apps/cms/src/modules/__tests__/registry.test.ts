import { defineType, list, richText, text } from '@litljomi/cms-schema';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeFields, type FieldDescriptor } from '@/editor/form/descriptors';
import { getModule, getType, modules } from '../registry';

/** Every rich-text field of a module's forms, nested fields included. */
const richTextFields = (tenant: string): FieldDescriptor[] => {
  const all = (fs: FieldDescriptor[]): FieldDescriptor[] => fs.flatMap((f) => [f, ...(f.of ? all([f.of]) : []), ...(f.fields ? all(f.fields) : [])]);
  return getModule(tenant)!.types.flatMap((t) => all(describeFields(t))).filter((f) => f.kind === 'richText');
};

describe('module registry', () => {
  it('registers labak, demo and dld, once each', () => {
    expect(modules.map((m) => m.tenant).sort()).toEqual(['demo', 'dld', 'labak', 'm4-probe']);
  });
  it('finds a module by its tenant slug', () => {
    expect(getModule('labak')?.tenant).toBe('labak');
    expect(getModule('demo')?.tenant).toBe('demo');
    expect(getModule('nope')).toBeUndefined();
  });
  it("returns labak's news type with its extra field secondaryImage", () => {
    const news = getType('labak', 'news');
    expect(news?.name).toBe('news');
    expect(news?.fields).toHaveProperty('secondaryImage');
  });
  it("gives labak's news form the sourceLabel text field (decision 42.2, Q2)", () => {
    const fields = describeFields(getType('labak', 'news')!);
    expect(fields.find((f) => f.key === 'sourceLabel')).toEqual({
      key: 'sourceLabel', kind: 'text', label: 'Texti á heimildahnappi', required: false, max: 80, multiline: false,
    });
  });
  it('returns undefined for a type the tenant does not have, or an unknown tenant', () => {
    expect(getType('demo', 'news')).toBeUndefined();
    expect(getType('demo', 'event')?.name).toBe('event');
    expect(getType('nope', 'news')).toBeUndefined();
  });
  // /t/[tenant]/assets/[assetId] is a static segment beside /t/[tenant]/[type]: a type named
  // "assets" would have its entry pages shadowed by the asset detail (plan M2-12).
  it('has no content type named after a static editor route segment', () => {
    const reserved = new Set(['assets']);
    for (const m of modules) for (const type of m.types) expect(reserved.has(type.name), `${m.tenant}/${type.name}`).toBe(false);
  });
  it('does not resolve inherited object properties as tenants or types', () => {
    expect(getModule('constructor')).toBeUndefined();
    expect(getType('labak', 'constructor')).toBeUndefined();
  });
  it("gives LABAK's news body the images option, and no other LABAK field", () => {
    expect(describeFields(getType('labak', 'news')!).find((f) => f.key === 'body')).toEqual({ key: 'body', kind: 'richText', label: 'Meginmál', required: false, images: true });
    expect(richTextFields('labak').map((f) => [f.key, f.images])).toEqual([['body', true]]);
  });
  // LABAK stage 3: images in rich text are opted into per field. DLD's editor is frozen, so its
  // rich-text fields are described exactly as before the option existed, and so is the demo
  // tenant's outside the browser suite's wiring (CMS_E2E_RICH_TEXT_IMAGES, unset here).
  it("describes DLD's and the demo tenant's rich-text fields without the images option", () => {
    for (const tenant of ['dld', 'demo']) {
      const fields = richTextFields(tenant);
      expect(fields.length, tenant).toBeGreaterThan(0);
      for (const f of fields) expect(f, `${tenant}/${f.key}`).toEqual({ key: f.key, kind: 'richText', label: f.label, required: f.required });
    }
  });
});

describe('rich-text descriptors', () => {
  const type = defineType({
    name: 'article',
    version: 1,
    label: 'Article',
    fields: {
      title: text({ label: 'Title' }),
      plain: richText({ label: 'Plain' }),
      off: richText({ label: 'Off', images: false }),
      body: richText({ label: 'Body', images: true, required: true }),
      answers: list(richText({ label: 'Answer', images: true }), { label: 'Answers' }),
    },
    preview: { title: 'title' },
    orderBy: 'title',
  });
  const [, plain, off, body, answers] = describeFields(type);

  it('has no images key when the option is off', () => {
    expect(plain).toEqual({ key: 'plain', kind: 'richText', label: 'Plain', required: false });
    expect(off).toEqual({ key: 'off', kind: 'richText', label: 'Off', required: false });
  });

  it('carries images: true when it is on, in a list item too', () => {
    expect(body).toEqual({ key: 'body', kind: 'richText', label: 'Body', required: true, images: true });
    expect(answers?.of).toEqual({ key: 'answers', kind: 'richText', label: 'Answer', required: true, images: true });
  });
});

describe("the browser suite's wiring (CMS_E2E_RICH_TEXT_IMAGES)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("turns images on in the demo event's description, adds a rich-text field without it, and leaves the rest as it is", async () => {
    vi.stubEnv('CMS_E2E_RICH_TEXT_IMAGES', '1');
    vi.resetModules();
    const wired = await import('../registry');
    const before = describeFields(getType('demo', 'event')!);
    const after = describeFields(wired.getType('demo', 'event')!);
    expect(after).toEqual([
      ...before.map((f) => (f.key === 'description' ? { ...f, images: true } : f)),
      { key: 'notes', kind: 'richText', label: 'Notes', required: false },
    ]);
    const type = wired.getType('demo', 'event')!;
    const original = getType('demo', 'event')!;
    expect([type.name, type.version, type.label, type.preview, type.orderBy]).toEqual([original.name, original.version, original.label, original.preview, original.orderBy]);
    // A fresh import gives fresh module objects, so the others are compared by their forms.
    const forms = (m: { types: Parameters<typeof describeFields>[0][] }) => m.types.map((t) => [t.name, describeFields(t)]);
    for (const tenant of ['dld', 'labak', 'm4-probe']) expect(forms(wired.getModule(tenant)!), tenant).toEqual(forms(getModule(tenant)!));
    for (const t of getModule('demo')!.types.filter((x) => x.name !== 'event')) expect(describeFields(wired.getType('demo', t.name)!)).toEqual(describeFields(t));
    const demo = wired.getModule('demo')!;
    expect([demo.structure, Object.keys(demo.site), demo.branding]).toEqual([getModule('demo')!.structure, Object.keys(getModule('demo')!.site), getModule('demo')!.branding]);
  });
});

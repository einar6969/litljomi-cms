import { defineType, list, richText, supportsDocuments, text } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { describeFields, type FieldDescriptor } from '@/editor/form/descriptors';
import { getAnalyticsWebsiteId, getMark, getModule, getType, modules } from '../registry';

/** Every rich-text field of a module's forms, nested fields included. */
const richTextFields = (tenant: string): FieldDescriptor[] => {
  const all = (fs: FieldDescriptor[]): FieldDescriptor[] => fs.flatMap((f) => [f, ...(f.of ? all([f.of]) : []), ...(f.fields ? all(f.fields) : [])]);
  return getModule(tenant)!.types.flatMap((t) => all(describeFields(t))).filter((f) => f.kind === 'richText');
};

describe('module registry', () => {
  it('registers the module of every tenant, once each', () => {
    expect(modules.map((m) => m.tenant).sort()).toEqual(['demo', 'dld', 'labak', 'litljomi', 'tort']);
  });
  it('finds a module by its tenant slug', () => {
    expect(getModule('labak')?.tenant).toBe('labak');
    expect(getModule('demo')?.tenant).toBe('demo');
    expect(getModule('nope')).toBeUndefined();
  });
  it("gives a tenant's brand mark only when its module declares one", () => {
    for (const m of modules) expect(getMark(m.tenant)).toBe(m.branding.mark?.svg);
    expect(getMark('nope')).toBeUndefined();
  });
  // Decisions 100 and 122.16: the tenants with „Tölfræði“.
  it('gives the Umami website id of the tenants whose modules name one, and of no other', () => {
    expect(modules.filter((m) => m.analytics).map((m) => m.tenant).sort()).toEqual(['dld', 'litljomi']);
    expect(getAnalyticsWebsiteId('dld')).toBe('4ab8d9d1-4991-455d-bfa2-41afcc5a6219');
    expect(getAnalyticsWebsiteId('demo')).toBeUndefined();
    expect(getAnalyticsWebsiteId('nope')).toBeUndefined();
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
      // WR-04: help where an editor could hesitate (why no button shows).
      help: 'Hnappurinn birtist aðeins ef hér er texti og heimildin er á öðrum vef.',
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
  // LABAK stage 3: images in rich text are opted into per field. DLD's fields don't, so its
  // rich-text fields are described exactly as before the option existed.
  it("describes DLD's rich-text fields without the images option, and with the documents option (LB-32)", () => {
    const fields = richTextFields('dld');
    expect(fields.length).toBeGreaterThan(0);
    for (const f of fields) expect(f, f.key).toEqual({ key: f.key, kind: 'richText', label: f.label, required: f.required, documents: true });
  });
  it('takes documents for DLD only (supportsDocuments)', () => {
    expect(['dld', 'labak', 'demo', 'tort'].map((slug) => supportsDocuments(getModule(slug)!))).toEqual([true, false, false, false]);
  });
  it("gives the demo event's description the images option, and its details the three of decision 122.4", () => {
    expect(richTextFields('demo').map((f) => [f.key, f.images, f.code, f.tables, f.components?.map((c) => c.name)])).toEqual([
      ['description', true, undefined, undefined, undefined],
      ['details', undefined, true, true, ['countdown', 'attendance-chart']],
    ]);
  });
  it.each(['dld', 'labak', 'tort'])('%s has none of the three: its site draws none of them', (slug) => {
    expect(richTextFields(slug).filter((f) => f.code || f.tables || f.components)).toEqual([]);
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

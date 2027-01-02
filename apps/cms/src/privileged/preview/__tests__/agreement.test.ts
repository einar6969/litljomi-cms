import { describe, expect, it } from 'vitest';
import type { AnyFieldKind, ContentType, GroupField, ListField, ReferenceField, SelectField } from '@litljomi/cms-schema';
import { validate } from '@/lib/publish-validation';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule, modules } from '@/modules/registry';
import { readPreview } from '../endpoint';
import { mintPreviewToken } from '../token';

// The token route and the preview endpoint judge a draft alike (architecture §7.5): over drafts made at
// random of every type of every module, neither accepts one the other refuses, both by their own way in.
// Publishing is judged beside them: whatever it accepts can be previewed, and a preview of a draft it
// refuses always shows a mark.

const NOW = 1_800_000_000;
const TENANT = '00000000-0000-4000-8000-00000000a002';
const ENTRY = '0b5d4c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e';
const RELEASED = '1c6e5d2f-3a4b-4c5d-9e8f-0a1b2c3d4e5f';
const UNPUBLISHED = '2d7f6e3a-4b5c-4d6e-8f9a-1b2c3d4e5f6a';
const SECRET = 'preview-secret-of-the-site-0123456789';

/** mulberry32: the same drafts in every run. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function valueOf(field: AnyFieldKind, next: () => number): unknown {
  const pick = <T>(...of: T[]): T => of[Math.floor(next() * of.length)]!;
  const roll = next();
  if (roll < 0.22) return pick(null, undefined);
  if (roll < 0.25) return pick<unknown>(7, 'x\ny', [], {}, true, 'rangt');
  const ref = () => ({ _ref: pick(RELEASED, UNPUBLISHED, ENTRY), _kind: 'entry' });
  const picture = () => ({ _ref: UNPUBLISHED, _kind: 'asset', alt: pick('', 'Alt') });
  switch (field.kind) {
    case 'text':
      return pick('', 'Orð', 'Orð', 'x'.repeat(700));
    case 'richText':
      return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Orð', ...(next() < 0.5 && { marks: [{ type: 'link', attrs: { entry: ref() } }] }) }] }] };
    case 'image':
      return picture();
    case 'date':
      return pick('2026-12-01', '2026-13-01');
    case 'datetime':
      return pick('2026-12-01T12:00:00Z', '2026-12-01T12:00:00.000Z', 'í gær');
    case 'number':
      return pick(3, -3);
    case 'boolean':
      return pick(true, false);
    case 'select':
      return pick((field as unknown as SelectField).options[0]!.value, 'nope');
    case 'link':
      return pick<unknown>({ href: 'https://a.test/' }, { href: '//a' }, { entry: ref() });
    case 'reference':
      return (field as ReferenceField) && ref();
    case 'video':
      return { url: pick('https://youtu.be/dQw4w9WgXcQ', ''), title: pick('Titill', ''), still: pick(null, picture()) };
    case 'group':
      return dataOf((field as unknown as GroupField).fields, next);
    case 'list':
      return Array.from({ length: Math.floor(next() * 4) }, (_, i) => ({ _key: next() < 0.02 ? 'k' : `k${i}`, value: valueOf((field as unknown as ListField).of as AnyFieldKind, next) }));
    default:
      throw new Error(`a field kind this test does not know: ${field.kind}`);
  }
}
/** A draft as the database holds one: JSON, so a field that was never written is absent. */
const dataOf = (fields: Record<string, AnyFieldKind>, next: () => number): Record<string, unknown> =>
  JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, valueOf(field, next)])))) as Record<string, unknown>;

async function both(tenant: string, type: ContentType, data: unknown, slug: string | null, releasedType: string) {
  const bundle = {
    format: 1,
    tenant,
    release: 1,
    generatedAt: '2026-10-02T00:00:00.000Z',
    entries: { [releasedType]: [{ id: RELEASED, revisionId: 'r', contentHash: 'h', slug: 'birt', title: 'Birt', sortAt: null, firstPublishedAt: '', lastPublishedAt: '', schemaVersion: 1, data: {} }] },
  };
  const answers: Record<string, unknown> = {
    worker_preview_tenant: TENANT,
    worker_preview_sites: [{ id: 's', preview_url: 'https://site.example/api/cms/preview', preview_secret: SECRET }],
    worker_preview_draft: { entry: { id: ENTRY, type: type.name, slug, archived: false, first_published_at: null, last_published_at: null }, draft: { data, version: 4, schema_version: type.version }, assets: [] },
    worker_previous_release: { id: 'r1', number: 1, bundle_path: `${tenant}/releases/1.json` },
  };
  const rpc = async (fn: string) => ({ data: answers[fn] ?? null, error: null });
  const rows: Record<string, unknown> = { entry_list: { tenant_id: TENANT, draft_version: 4 }, my_tenants: { id: TENANT, slug: tenant, status: 'active' } };
  const from = (table: string) => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: rows[table], error: null }) };
    return query;
  };
  const admin = { rpc, schema: () => ({ rpc }) } as unknown as SupabaseClient;
  const editor = { auth: { getUser: async () => ({ data: { user: {} }, error: null }) }, schema: () => ({ from }) } as unknown as SupabaseClient;
  const shared = { admin, nowSeconds: () => NOW, storage: { download: async () => new TextEncoder().encode(JSON.stringify(bundle)) } };
  const minted = await mintPreviewToken({ editor, ...shared }, { entryId: ENTRY });
  // The endpoint is asked with a token of its own, so a refusal by the route hides nothing.
  const { signPreviewToken } = await import('@litljomi/cms-sdk');
  const token = signPreviewToken({ tenant, entry_id: ENTRY, draft_version: 4, exp: NOW + 600 }, SECRET);
  return { minted, read: await readPreview(shared, { tenant, token }) };
}

describe.each(modules.map((m) => m.tenant))('drafts of %s', (tenant) => {
  it('the token route and the endpoint agree on every one', async () => {
    const next = random(20261230);
    const module = getModule(tenant)!;
    let accepted = 0;
    let marked = 0;
    let refused = 0;
    for (const type of module.types) {
      for (let i = 0; i < 400; i++) {
        // Some drafts that are nearly whole: made until few things are wrong, so that both answers are met.
        let data = dataOf(type.fields, next);
        for (let tries = 0; i % 2 === 0 && tries < 40 && (validate(type, data)?.issues as unknown[] | undefined)?.length; tries++) {
          const again = dataOf(type.fields, next);
          for (const issue of validate(type, data)!.issues as { path: string[] }[]) if (next() < 0.8) data = { ...data, [issue.path[0]!]: again[issue.path[0]!] };
        }
        const releasedType = module.types[Math.floor(next() * module.types.length)]!.name;
        const { minted, read } = await both(tenant, type, data, next() < 0.5 ? null : 'slod', releasedType);
        const what = JSON.stringify({ type: type.name, data });
        expect(minted.ok, what).toBe(read.ok);
        if (!read.ok) {
          expect(minted, what).toMatchObject({ failure: 'draft_invalid' });
          refused++;
          continue;
        }
        accepted++;
        const shown = JSON.stringify(read.bundle.entries[type.name]!.find((e) => e.id === ENTRY));
        const publishable = validate(type, data) === null;
        // Marked if and only if publishing has something against it.
        expect(shown.includes('[Vantar: '), what).toBe(!publishable);
        if (!publishable) marked++;
        if (minted.ok && module.site[type.name]?.path) {
          // The page the token opens is in the content the endpoint gives.
          const { slug } = read.bundle.entries[type.name]!.find((e) => e.id === ENTRY)!;
          expect(new URL(minted.url).searchParams.get('path')!.endsWith(`/${slug}`), what).toBe(true);
        }
      }
    }
    // The drafts met every answer, so the agreement says something.
    expect(accepted).toBeGreaterThan(50);
    expect(marked).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(50);
  }, 60_000);
});

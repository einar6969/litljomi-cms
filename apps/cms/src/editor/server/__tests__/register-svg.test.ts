// @vitest-environment node
// An SVG at the one way into the library (architecture §5.6; decision 122.7): read by the CMS's own reader, recorded
// with what it read, given to no image library, and refused with the reason and taken out of Storage otherwise.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const counted = vi.hoisted(() => [] as unknown[][]);
vi.mock('../friction', () => ({ recordFriction: (_client: unknown, ...pair: unknown[]) => void counted.push(pair) }));
const decoded = vi.hoisted(() => [] as string[]);
vi.mock('sharp', async (original) => {
  const real = (await original<typeof import('sharp')>()).default;
  return { default: Object.assign((...args: Parameters<typeof real>) => (decoded.push('sharp'), real(...args)), real) };
});

const { registerOriginal } = await import('../register-original');
const { ensureThumbnail } = await import('../thumbnail');

const ID = '00000000-0000-4000-8000-0000000000a1';
const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'demo', name: 'Demo', status: 'active' as const };
const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120.4 40"><title>x</title><path d="M1 1h2"/></svg>';

let object: string;
let calls: [string, unknown][];
let discarded: number;
beforeEach(() => {
  object = GOOD;
  calls = [];
  discarded = 0;
  counted.length = 0;
  decoded.length = 0;
});
const client = {
  storage: { from: () => ({ download: async (path: string) => (calls.push(['download', path]), { data: new Blob([object]), error: null }), upload: async () => (calls.push(['upload', null]), { error: null }) }) },
  rpc: async (name: string, args: unknown) => (calls.push([name, args]), { data: ID, error: null }),
} as never;
const register = (filename = 'merki.svg', slug = 'demo') =>
  registerOriginal(client, { ...TENANT, slug }, { assetId: ID, path: `${TENANT.id}/${ID}/${filename}`, filename, name: 'Merkið.svg' }, async () => void discarded++);

describe('registering an SVG', () => {
  it('records what the reader read, and nothing of it reaches sharp', async () => {
    await expect(register()).resolves.toEqual({ ok: true, assetId: ID, defaultAlt: null, scanned: false });
    expect(calls.map(([name]) => name)).toEqual(['download', 'register_upload']);
    expect(calls[1]![1]).toMatchObject({ p_mime: 'image/svg+xml', p_width: 120, p_height: 40, p_bytes: GOOD.length, p_sha256: createHash('sha256').update(GOOD).digest('hex'), p_display_name: 'Merkið.svg', p_default_alt: null, p_pages: null, p_has_text: null });
    expect([discarded, decoded.length, counted.length]).toEqual([0, 0, 0]);
  });

  it('refuses one outside the subset with its reason, records nothing, and has it removed', async () => {
    for (const [inside, code] of [['<style/>', 'svg-style'], ['<text>a</text>', 'svg-text'], ['<script/>', 'svg-content'], ['<image/>', 'svg-picture']] as const) {
      object = GOOD.replace('<path', `${inside}<path`);
      await expect(register()).resolves.toEqual({ ok: false, code });
    }
    object = `${GOOD}${' '.repeat(1_048_576)}`;
    await expect(register()).resolves.toEqual({ ok: false, code: 'svg-size' });
    expect(calls.every(([name]) => name === 'download')).toBe(true);
    expect([discarded, decoded.length]).toEqual([5, 0]);
    expect(counted).toEqual([...Array(4).fill(['upload_rejected', 'type']), ['upload_rejected', 'size']]);
  });

  it('refuses a good one in a tenant whose fields take none, and has it removed', async () => {
    for (const slug of ['labak', 'dld', 'tort', 'unknown']) await expect(register('merki.svg', slug)).resolves.toEqual({ ok: false, code: 'type' });
    expect([discarded, calls.length]).toEqual([4, 4]);
  });

  it('under another name it is no picture, and is removed too', async () => {
    await expect(register('merki.png')).resolves.toEqual({ ok: false, code: 'type' });
    object = '%PDF-1.7 not one';
    await expect(register('merki.png')).resolves.toMatchObject({ ok: false });
    expect([discarded, decoded.length]).toEqual([1, 0]);
  });

  it('has no thumbnail, and asking for one reads nothing', async () => {
    await expect(ensureThumbnail(client, { id: ID, tenant_id: TENANT.id, original_path: `${TENANT.id}/${ID}/merki.svg`, thumb_path: null })).resolves.toEqual({ ok: false, code: 'error' });
    expect([calls.length, decoded.length]).toEqual([0, 0]);
  });
});

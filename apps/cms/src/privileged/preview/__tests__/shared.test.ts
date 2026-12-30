import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyPreviewToken } from '@litljomi/cms-sdk';
import { temporarySlug } from '@/lib/preview-pages';
import { newSharedPreviewKey, sharedPreviewKeyHash } from '@/lib/shared-preview-key';
import { SHARED_PREVIEW_KEY, sharedPreviewAddress } from '@/lib/shared-preview';
import type { SupabaseClient } from '@/lib/supabase/types';
import { handleSharedAnswer, handleSharedOpen, handleSharedRead, type SharedDeps } from '../shared';

// The reader's side of „Deila forskoðun“ with a fake client (architecture §7.5). What makes a link open or not
// is the database's (157_shared_preview.test.sql), and the whole path is shared-preview.integration.test.ts.

const NOW = 1_800_000_000;
const TENANT = '00000000-0000-4000-8000-00000000a002';
const ENTRY = '0b5d4c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e';
const LINK = '3e8a7f4b-5c6d-4e7f-9a0b-2c3d4e5f6a7b';
const SECRET = 'preview-secret-of-the-site-0123456789';
const KEY = 'k'.repeat(43);
const HASH = createHash('sha256').update(KEY).digest('hex');
const OWN = 'https://cms.example';

const open = () => ({
  open: true,
  id: LINK,
  tenant_id: TENANT,
  tenant_slug: 'demo',
  tenant_name: 'Sýnishorn',
  question: 'Er dagsetningin rétt?',
  copy: 2,
  entry: { id: ENTRY, type: 'event', slug: 'tonleikar', archived: false, first_published_at: '2026-10-01T00:00:00+00:00', last_published_at: '2026-10-02T00:00:00+00:00' },
  draft: { data: { title: 'Tónleikar', startDate: '2026-12-01' }, version: 4, schema_version: 1 } as { data: unknown; version: number; schema_version: number },
  assets: [],
});

let state: { link: ReturnType<typeof open> | { open: false } | null; sites: unknown[]; answer: string; error: { code: string; message: string } | null; calls: [string, Record<string, unknown>][] };
let made: number;

const deps = (): SharedDeps => {
  made += 1;
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    state.calls.push([fn, args]);
    if (state.error) return { data: null, error: state.error, status: 500 };
    if (fn === 'worker_shared_preview') return { data: args.p_key_hash === HASH ? state.link : null, error: null };
    if (fn === 'worker_preview_sites') return { data: state.sites, error: null };
    if (fn === 'worker_previous_release') return { data: { id: null }, error: null };
    if (fn === 'worker_answer_shared_preview') return { data: state.answer, error: null };
    throw new Error(`unexpected rpc ${fn}`);
  };
  return { admin: { rpc, schema: () => ({ rpc }) } as unknown as SupabaseClient, nowSeconds: () => NOW };
};

const post = (body: unknown, headers: Record<string, string | null> = {}) => {
  const all: Record<string, string | null> = { origin: OWN, 'content-type': 'application/json', ...headers };
  return new Request(`${OWN}/api/shared-preview/x`, {
    method: 'POST',
    headers: Object.fromEntries(Object.entries(all).filter((h): h is [string, string] => h[1] !== null)),
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
};
const said = async (res: Response) => ({ status: res.status, body: await res.json() });
const answer = (o: Record<string, unknown> = {}) => ({ key: KEY, copy: 2, name: 'Jóna', verdict: 'ok', ...o });

beforeEach(() => {
  made = 0;
  state = { link: open(), sites: [{ id: 's', preview_url: 'https://demo.example/api/cms/preview', preview_secret: SECRET }], answer: 'answered', error: null, calls: [] };
});
afterEach(() => vi.restoreAllMocks());

describe('the key', () => {
  it('is 32 random bytes, kept as its SHA-256, and is only in the fragment of the address', () => {
    const { key, hash } = newSharedPreviewKey();
    expect(key).toMatch(SHARED_PREVIEW_KEY);
    expect(Buffer.from(key, 'base64url')).toHaveLength(32);
    expect(hash).toBe(createHash('sha256').update(key).digest('hex'));
    expect(newSharedPreviewKey().key).not.toBe(key);
    const url = new URL(sharedPreviewAddress(OWN, key));
    expect([url.pathname, url.search, url.hash]).toEqual(['/shared-preview', '', `#${key}`]);
    expect(() => sharedPreviewKeyHash('x')).toThrow('not a key');
  });
});

describe('what every request must be', () => {
  const all = [handleSharedRead, handleSharedOpen, handleSharedAnswer];
  it.each([
    ['another origin', { origin: 'https://evil.example' }, 403],
    ['no origin', { origin: null }, 403],
    ['the origin of a sandboxed page', { origin: 'null' }, 403],
    ['a form', { 'content-type': 'application/x-www-form-urlencoded' }, 400],
    ['a form that sends JSON as plain text', { 'content-type': 'text/plain' }, 400],
  ])('refuses %s, before the database is asked', async (_name, headers, status) => {
    for (const handler of all) expect((await handler(post(answer(), headers as Record<string, string | null>), deps)).status).toBe(status);
    expect(made).toBe(0);
  });
  it.each([
    ['no JSON', '{'],
    ['another key beside', { key: KEY, copy: 2, name: 'x', verdict: 'ok', tenant: 'demo' }],
    ['no key', {}],
    ['a body that is too long', { key: KEY, copy: 2, name: 'x', verdict: 'ok', comment: 'x'.repeat(40_000) }],
  ])('refuses %s', async (_name, body) => {
    for (const handler of all) expect((await handler(post(body), deps)).status).toBe(400);
    expect(made).toBe(0);
  });
  it('is never cached, sends no referrer and is in no search', async () => {
    for (const res of [await handleSharedRead(post({ key: KEY }), deps), await handleSharedRead(post({ key: 'x' }), deps), await handleSharedRead(post('{'), deps)]) {
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(res.headers.get('x-robots-tag')).toContain('noindex');
    }
  });
});

describe('a link that is not open', () => {
  it('has one answer, whatever the reason: no such key, a key of another shape, a link that is shut', async () => {
    const answers = [];
    for (const [link, key] of [[null, KEY], [open(), 'z'.repeat(43)], [open(), 'z'], [{ open: false }, KEY]] as const) {
      state.link = link as typeof state.link;
      state.answer = 'closed';
      answers.push(await said(await handleSharedRead(post({ key }), deps)), await said(await handleSharedOpen(post({ key }), deps)), await said(await handleSharedAnswer(post(answer({ key })), deps)));
    }
    for (const one of answers) expect(one).toEqual({ status: 404, body: { error: 'ended' } });
  });
});

describe('reading a link', () => {
  it('gives the workspace, the question and the copy, and nothing else of what the database answered', async () => {
    expect(await said(await handleSharedRead(post({ key: KEY }), deps))).toEqual({ status: 200, body: { workspace: 'Sýnishorn', question: 'Er dagsetningin rétt?', copy: 2 } });
    expect(state.calls).toEqual([['worker_shared_preview', { p_id: null, p_key_hash: HASH }]]);
  });
});

describe('opening the preview', () => {
  const opened = async () => {
    const { status, body } = await said(await handleSharedOpen(post({ key: KEY }), deps));
    expect(status).toBe(200);
    const url = new URL((body as { url: string }).url);
    return { body: body as { url: string; copy: number }, url, claims: verifyPreviewToken({ token: url.searchParams.get('token')!, secrets: [SECRET], nowSeconds: NOW }) };
  };
  it("makes a ten-minute token that names the link and not the entry, and opens the entry's page", async () => {
    const { body, url, claims } = await opened();
    expect(claims).toEqual({ tenant: 'demo', entry_id: LINK, draft_version: 4, exp: NOW + 600 });
    expect(Object.keys(body).sort()).toEqual(['copy', 'url']);
    expect(body.copy).toBe(2);
    expect(url.searchParams.get('path')).toBe('/events/tonleikar');
    expect(state.calls.map(([fn]) => fn)).not.toContain('worker_preview_draft');
  });
  it('is at a temporary address before the first publication', async () => {
    const link = open();
    state.link = { ...link, entry: { ...link.entry, slug: null as unknown as string } };
    expect((await opened()).url.searchParams.get('path')).toBe(`/events/${temporarySlug(ENTRY)}`);
  });
  it('says so when the site can not show it: no site, two of them, an address that is not https, a copy that can not be shown', async () => {
    const site = state.sites[0] as Record<string, unknown>;
    for (const sites of [[], [site, { ...site, id: 't' }], [{ ...site, preview_url: 'http://demo.example/p' }]]) {
      state.sites = sites;
      expect(await said(await handleSharedOpen(post({ key: KEY }), deps))).toEqual({ status: 409, body: { error: 'unavailable' } });
    }
    state.sites = [site];
    state.link = { ...open(), draft: { data: { title: 'x' }, version: 4, schema_version: 99 } };
    expect(await said(await handleSharedOpen(post({ key: KEY }), deps))).toEqual({ status: 409, body: { error: 'unavailable' } });
  });
});

describe('answering', () => {
  const sent = () => state.calls.find(([fn]) => fn === 'worker_answer_shared_preview')?.[1];
  it('stores the name, the verdict and the comment for the copy the reader had', async () => {
    expect(await said(await handleSharedAnswer(post(answer({ verdict: 'change', comment: 'Röng dagsetning.\r\nÁ að vera 2.' })), deps))).toEqual({ status: 200, body: { answered: true } });
    expect(sent()).toEqual({ p_key_hash: HASH, p_copy: 2, p_name: 'Jóna', p_verdict: 'change', p_comment: 'Röng dagsetning.\nÁ að vera 2.' });
  });
  it('keeps no letters that hide or turn the text about', async () => {
    await handleSharedAnswer(post(answer({ name: ' Jóna\u202E \n Jóns\u0000 ', comment: '  ' })), deps);
    expect(sent()).toMatchObject({ p_name: 'Jóna Jóns', p_comment: null });
  });
  it.each(['👩‍👩‍👧 Fjölskyldan', '❤️', '🏳️‍🌈', '1️⃣', '🏴󠁧󠁢󠁳󠁣󠁴󠁿', 'می‌خواهم', 'Ég'])('keeps %s whole', async (text) => {
    expect((await handleSharedAnswer(post(answer({ name: text, verdict: 'change', comment: text })), deps)).status).toBe(200);
    expect(sent()).toMatchObject({ p_name: text, p_comment: text });
  });
  it('a comment that shows nothing is none', async () => {
    await handleSharedAnswer(post(answer({ comment: '\u200B' })), deps);
    expect(sent()).toMatchObject({ p_comment: null });
  });
  // Zero width space and joiner, word joiner, soft hyphen, Hangul filler, braille blank, a variation selector, a tag, a mark on nothing.
  it.each(['\u200B', '\u200D', '\u2060', '\u00AD', '\u3164', '\u2800', '\uFE0F', '\u{E0061}', '\u061C', '\uFEFF', '\u0301', '\u200B \u2060'].map((text) => [text.codePointAt(0)!.toString(16), text]))('refuses a name, and what is to change, of nothing but U+%s', async (_code, text) => {
    expect((await handleSharedAnswer(post(answer({ name: text })), deps)).status).toBe(400);
    expect((await handleSharedAnswer(post(answer({ verdict: 'change', comment: text })), deps)).status).toBe(400);
    expect(state.calls).toEqual([]);
  });
  it.each([
    ['no name', { name: ' \u200E ' }],
    ['a name of 81 letters', { name: 'x'.repeat(81) }],
    ['another verdict', { verdict: 'maybe' }],
    ['a change without a comment', { verdict: 'change' }],
    ['a change with an empty one', { verdict: 'change', comment: ' \n' }],
    ['a comment of 2,001 letters', { comment: 'x'.repeat(2001) }],
    ['a copy that is no number', { copy: '2' }],
  ])('refuses %s', async (_name, o) => {
    expect((await handleSharedAnswer(post(answer(o)), deps)).status).toBe(400);
    expect(state.calls).toEqual([]);
  });
  it.each(['changed', 'full'])('passes on that the link has %s', async (result) => {
    state.answer = result;
    expect(await said(await handleSharedAnswer(post(answer()), deps))).toEqual({ status: 409, body: { error: result } });
  });
});

it('logs neither the key nor what was typed when something fails', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  state.error = { code: '22021', message: `invalid: Leyndarmál ${KEY}` };
  expect(await said(await handleSharedAnswer(post(answer({ comment: 'Leyndarmál' })), deps))).toEqual({ status: 500, body: { error: 'error' } });
  expect(log.mock.calls.flat().join(' ')).toContain('22021');
  expect(log.mock.calls.flat().join(' ')).not.toMatch(/Leyndarmál|kkkk/);
});

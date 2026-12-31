// POST /api/share-card (privileged/preview/share-card.ts; ST-01): the request's checks, the switch, the token that
// authorizes, and what is answered. `mintPreviewToken` has its own tests (token.test.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShareCard } from '@/editor/share-card';

vi.mock('server-only', () => ({}));
const mint = vi.fn();
vi.mock('../token', () => ({ mintPreviewToken: mint, MINT_STATUS: { auth: 401, not_found: 404, preview_unavailable: 409, site_required: 409, draft_invalid: 422, path_unknown: 400 } }));
const read = vi.fn();
vi.mock('../share-card-read', () => ({ readShareCard: read }));
const enabled = vi.fn();
vi.mock('@/editor/server/feature-switch', () => ({ featureEnabled: enabled }));
const { handleShareCardRequest } = await import('../share-card');

const ENTRY = '00000000-0000-4000-8000-000000000001';
const CARD: ShareCard = { siteName: 'S', title: 'T', description: null, picture: { state: 'none' }, search: { title: 'T', description: null, address: 'https://s.example' } };
const row = vi.fn();
const editor = { schema: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: row }) }) }) }) } as never;
const deps = vi.fn(async () => ({ editor, admin: {} as never, nowSeconds: () => 0, storageOrigin: 'https://store.example' }));
const post = (body: unknown = { entryId: ENTRY }, headers: Record<string, string> = {}) =>
  handleShareCardRequest(new Request('https://cms.example/api/share-card', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }), deps);

beforeEach(() => {
  vi.clearAllMocks();
  row.mockResolvedValue({ data: { tenant_id: 't1' }, error: null });
  enabled.mockResolvedValue(true);
  mint.mockResolvedValue({ ok: true, token: 'tkn', expiresAt: 1, url: 'https://site.example/api/cms/preview?token=tkn' });
  read.mockResolvedValue(CARD);
});

describe('POST /api/share-card', () => {
  it('answers the card of the page the editor\'s own token opens, never cached, and never the token', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ card: CARD });
    expect(body).not.toContain('tkn');
    expect(enabled).toHaveBeenCalledWith(editor, 'share_card', 't1');
    expect(mint).toHaveBeenCalledWith(expect.anything(), { entryId: ENTRY });
    expect(read).toHaveBeenCalledWith('https://site.example/api/cms/preview?token=tkn', { storageOrigin: 'https://store.example' });
  });

  it.each<[string, unknown, Record<string, string>, number]>([
    ['another origin', { entryId: ENTRY }, { origin: 'https://evil.example' }, 403],
    ['a form', 'entryId=1', { 'content-type': 'application/x-www-form-urlencoded' }, 400],
    ['no JSON', '{', {}, 400],
    ['another body', { entryId: ENTRY, url: 'https://evil.example' }, {}, 400],
  ])('refuses %s before anything is read', async (_name, body, headers, status) => {
    expect((await post(body, headers)).status).toBe(status);
    expect(deps).not.toHaveBeenCalled();
    expect(mint).not.toHaveBeenCalled();
  });

  it('refuses where the switch is off, without minting a token', async () => {
    enabled.mockResolvedValue(false);
    const res = await post();
    expect([res.status, await res.json()]).toEqual([409, { error: 'feature_off' }]);
    expect(mint).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ['auth', 401],
    ['not_found', 404],
    ['preview_unavailable', 409],
  ])('passes on the token\'s own refusal, %s', async (failure, status) => {
    row.mockResolvedValue({ data: null, error: null });
    mint.mockResolvedValue({ ok: false, failure });
    const res = await post();
    expect([res.status, await res.json()]).toEqual([status, { error: failure }]);
    expect(read).not.toHaveBeenCalled();
  });

  it('names the fields of a draft that cannot be previewed', async () => {
    mint.mockResolvedValue({ ok: false, failure: 'draft_invalid', fields: ['startDate'] });
    const res = await post();
    expect([res.status, await res.json()]).toEqual([422, { error: 'draft_invalid', fields: ['startDate'] }]);
  });

  it('never reads a page for an entry the switch could not be asked for', async () => {
    row.mockResolvedValue({ data: null, error: null });
    expect((await post()).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });

  it('says that the page could not be read', async () => {
    read.mockResolvedValue(null);
    const res = await post();
    expect([res.status, await res.json()]).toEqual([502, { error: 'page_unread' }]);
  });

  it('answers 500 and logs nothing that could hold the token', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    read.mockRejectedValue(new Error('https://site.example?token=tkn'));
    expect((await post()).status).toBe(500);
    expect(JSON.stringify(log.mock.calls)).not.toContain('tkn');
    log.mockRestore();
  });
});

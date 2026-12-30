// The endpoints of the media tools (alt-actions.ts, replace-actions.ts, requestPublishSeveralAction): what they take before anything is read or changed.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ user: { id: 'u1' } as object | null, clients: 0, rpc: vi.fn(async () => ({ data: null, error: null })) }));
vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/lib/worker-trigger', () => ({ triggerWorker: async () => {} }));
vi.mock('@/lib/supabase/server', () => ({
  createEditorClient: vi.fn(async () => (state.clients++, { auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) }, rpc: state.rpc })),
}));
vi.mock('@/lib/tenant', () => ({ resolveTenant: async (_c: unknown, slug: string) => (slug === 'mine' ? { id: 't1', slug, status: 'active' } : slug === 'closed' ? { id: 't2', slug, status: 'suspended' } : null), isActive: (row: { status: string }) => row.status === 'active' }));
const edits = vi.hoisted(() => ({ editDraft: vi.fn(), altEntries: vi.fn(async () => []) }));
vi.mock('@/editor/server/draft-edits', async (original) => ({ ...(await original<object>()), ...edits }));
const files = vi.hoisted(() => ({ mayReplace: vi.fn(async () => true), replaceFile: vi.fn(async () => ({ done: [], failed: [] })), loadReplacePlan: vi.fn(async () => null) }));
vi.mock('@/editor/server/replace-file', () => files);
vi.mock('@/editor/server/alt-round', () => ({ loadAltRound: vi.fn(async () => ({ items: [], waiting: 0 })), countWaitingAlts: vi.fn(async () => 3) }));

const { altEntriesAction, altRoundAction, answerAltAction } = await import('../alt-actions');
const { replaceFileAction, replacePlanAction } = await import('../replace-actions');
const { requestPublishSeveralAction } = await import('../publish-actions');

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const use = { entryId: id(1), path: '$."image"', assetId: id(2) };
beforeEach(() => {
  state.user = { id: 'u1' };
  state.clients = 0;
  state.rpc.mockClear();
  edits.editDraft.mockReset().mockResolvedValue({ ok: true });
  files.mayReplace.mockReset().mockResolvedValue(true);
  files.replaceFile.mockClear();
});

describe('what the endpoints refuse unread', () => {
  it.each([
    ['an empty text', () => answerAltAction('mine', use, { alt: '  \n ' })],
    ['a text over the limit', () => answerAltAction('mine', use, { alt: 'x'.repeat(5000) })],
    ['a text and a decoration at once', () => answerAltAction('mine', use, { alt: 'x', decorative: true } as never)],
    ['a use that is no path', () => answerAltAction('mine', { ...use, path: 'image' }, { alt: 'x' })],
    ['a use that is no id', () => answerAltAction('mine', { ...use, entryId: 'x' }, { alt: 'x' })],
    ['more skipped than a session keeps', () => altRoundAction('mine', Array.from({ length: 501 }, () => ({ entryId: id(1), path: '$."a"' })))],
    ['more entries than a call reads', () => altEntriesAction('mine', Array.from({ length: 21 }, (_, n) => id(n)))],
    ['more entries than a call changes', () => replaceFileAction('mine', id(1), id(2), Array.from({ length: 11 }, (_, n) => id(n)))],
    ['a file that is no id', () => replacePlanAction('mine', 'x', id(2))],
  ])('%s', async (_what, call) => {
    await expect(call()).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(state.clients).toBe(0);
  });
  it('more entries than are published at once, one named twice included', async () => {
    await expect(requestPublishSeveralAction(Array.from({ length: 21 }, (_, n) => ({ id: id(n), version: 1 })))).resolves.toEqual({ error: 'invalid' });
    await expect(requestPublishSeveralAction([{ id: id(1), version: 1 }, { id: id(1), version: 2 }])).resolves.toEqual({ error: 'invalid' });
    await expect(requestPublishSeveralAction([])).resolves.toEqual({ error: 'invalid' });
    expect(state.clients).toBe(0);
  });
});

describe('who may use them', () => {
  const calls = () => [answerAltAction('mine', use, { alt: 'x' }), altRoundAction('mine', []), altEntriesAction('mine', [id(1)]), replacePlanAction('mine', id(1), id(2)), replaceFileAction('mine', id(1), id(2), [id(3)])];
  it('no one without a session', async () => {
    state.user = null;
    for (const answer of await Promise.all(calls())) expect(answer).toEqual({ ok: false, code: 'auth' });
    expect(edits.editDraft).not.toHaveBeenCalled();
  });
  it.each(['another', 'closed'])('no one in a tenant that is not theirs, or not active (%s)', async (slug) => {
    await expect(answerAltAction(slug, use, { alt: 'x' })).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(replaceFileAction(slug, id(1), id(2), [id(3)])).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(edits.editDraft).not.toHaveBeenCalled();
    expect(files.replaceFile).not.toHaveBeenCalled();
  });
});

describe('answerAltAction', () => {
  it("gives the text to a file that has none, once it is saved, and is no failure when that can't be", async () => {
    state.rpc.mockRejectedValueOnce(new Error('offline'));
    await expect(answerAltAction('mine', use, { alt: ' Rúgbrauð  á borði ' })).resolves.toEqual({ ok: true });
    expect(state.rpc.mock.calls).toEqual([['fill_asset_alt', { p_asset_id: id(2), p_alt: 'Rúgbrauð á borði' }]]);
  });
  it('gives the file nothing for a decoration, or for an answer that was not saved', async () => {
    await answerAltAction('mine', use, { decorative: true });
    edits.editDraft.mockResolvedValue({ ok: false, code: 'gone' });
    await expect(answerAltAction('mine', use, { alt: 'x' })).resolves.toEqual({ ok: false, code: 'gone', waiting: 3 });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe('an answer whose reply was lost', () => {
  it('is saved when it is given again, and not gone', async () => {
    const data = { image: { _ref: id(2), _kind: 'asset', alt: 'Ofn' } };
    edits.editDraft.mockImplementation(async (_c: unknown, _e: string, _t: string, change: (d: object) => unknown) => (typeof change(data) === 'string' ? { ok: false, code: change(data) } : { ok: true }));
    await expect(answerAltAction('mine', use, { alt: 'Ofn' })).resolves.toEqual({ ok: true });
    await expect(answerAltAction('mine', use, { alt: 'Borð' })).resolves.toEqual({ ok: false, code: 'gone', waiting: 3 });
  });
});

describe('replaceFileAction', () => {
  it('changes nothing when the one file may not stand in the other’s place', async () => {
    files.mayReplace.mockResolvedValue(false);
    await expect(replaceFileAction('mine', id(1), id(2), [id(3)])).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(files.replaceFile).not.toHaveBeenCalled();
  });
});

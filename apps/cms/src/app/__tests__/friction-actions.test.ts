// What the browser may tell the friction record: a reason of the list, and nothing else gets through.
import { beforeEach, expect, it, vi } from 'vitest';

const recordFriction = vi.hoisted(() => vi.fn());
const createEditorClient = vi.hoisted(() => vi.fn(async () => 'client'));
const hasSession = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/editor/server/entry-context', () => ({ hasSession }));
vi.mock('@/editor/server/friction', () => ({ recordFriction }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient }));
const { recordPageErrorAction, recordPublishRefusedAction, recordUploadRejectedAction } = await import('../friction-actions');

beforeEach(() => vi.clearAllMocks());

it('passes a known reason on, with the editor\'s own session', async () => {
  await recordUploadRejectedAction('type');
  await recordUploadRejectedAction('type_heic');
  await recordPublishRefusedAction('too_long');
  await recordPageErrorAction();
  expect(recordFriction.mock.calls).toEqual([['client', 'upload_rejected', 'type'], ['client', 'upload_rejected', 'type_heic'], ['client', 'publish_refused', 'too_long'], ['client', 'page_error', 'page']]);
});

it('drops anything else, without asking the database', async () => {
  for (const value of ['mynd.heic', 'image/heic', '', null, 7, { reason: 'type' }, 'other'] as never[]) await recordUploadRejectedAction(value);
  for (const value of ['Fyrirsögn', 'type', null, ['other']] as never[]) await recordPublishRefusedAction(value);
  await (recordPageErrorAction as (...args: unknown[]) => Promise<void>)('entry_list: 42501');
  expect(recordFriction.mock.calls).toEqual([['client', 'page_error', 'page']]);
});

it('counts nothing without a session', async () => {
  hasSession.mockResolvedValue(false);
  await recordUploadRejectedAction('size');
  await recordPublishRefusedAction('other');
  await recordPageErrorAction();
  hasSession.mockResolvedValue(true);
  expect(recordFriction).not.toHaveBeenCalled();
});

it('answers nothing and never fails', async () => {
  createEditorClient.mockRejectedValue(new Error('cookies'));
  await expect(recordUploadRejectedAction('size')).resolves.toBeUndefined();
  await expect(recordPublishRefusedAction('other')).resolves.toBeUndefined();
  await expect(recordPageErrorAction()).resolves.toBeUndefined();
});

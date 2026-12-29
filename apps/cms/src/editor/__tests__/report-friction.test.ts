import { beforeEach, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({ recordUploadRejectedAction: vi.fn(async () => undefined), recordPublishRefusedAction: vi.fn(async () => undefined), recordPageErrorAction: vi.fn(async () => undefined) }));
vi.mock('@/app/friction-actions', () => actions);
const { reportPageError, reportPublishRefused, reportUploadRejected } = await import('../report-friction');

beforeEach(() => vi.clearAllMocks());
const settle = () => new Promise((resolve) => setTimeout(resolve));

it('files refused together are one count per reason, and later ones count again', async () => {
  for (const reason of ['type', 'type', 'size', 'type'] as const) reportUploadRejected(reason);
  await settle();
  expect(actions.recordUploadRejectedAction.mock.calls).toEqual([['type'], ['size']]);
  reportUploadRejected('type');
  await settle();
  expect(actions.recordUploadRejectedAction).toHaveBeenCalledTimes(3);
});

it('a count that fails, at once or later, is nobody\'s error', async () => {
  actions.recordPageErrorAction.mockRejectedValueOnce(new Error('offline'));
  actions.recordPublishRefusedAction.mockImplementationOnce(() => {
    throw new Error('gone');
  });
  expect(() => reportPageError()).not.toThrow();
  expect(() => reportPublishRefused('other')).not.toThrow();
  await settle();
});

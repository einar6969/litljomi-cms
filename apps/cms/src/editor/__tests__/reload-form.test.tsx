// @vitest-environment jsdom
// The real form in its real wrapper, on a page that a reload brought from before the last save landed (spec
// §5.5, "After a reload"): what the page before left in the tab, and what this one does with it.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const actions = vi.hoisted(() => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), setSlugAction: vi.fn(), restoreRevisionAction: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => router }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => actions);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));

const { CurrentEntryForm } = await import('../form/CurrentEntryForm');
const { SAVED_KEY_PREFIX } = await import('../seen-versions');
const { announceSignOut, unsavedKey } = await import('../unsaved');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const USER = '00000000-0000-4000-8000-0000000000b1';
const FIELDS = [{ key: 'title', kind: 'text', label: 'Titill', required: true }];
let entry: string; // one of its own for each test: a tab's memory of versions outlives the page here
let count = 0;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  entry = `00000000-0000-4000-8000-0000000001e${(count += 1)}`;
  sessionStorage.clear();
  localStorage.clear();
  vi.useFakeTimers();
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const pause = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const page = (version: number, title: string) =>
  act(async () => root.render(<CurrentEntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={entry} fields={FIELDS} titleKey="title" initialData={{ title }} initialVersion={version} />));
const input = () => container.querySelector<HTMLTextAreaElement>('#field-title');
const savedKey = () => sessionStorage.getItem(SAVED_KEY_PREFIX + entry);
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input(), text);
    input()!.dispatchEvent(new Event('input', { bubbles: true }));
  });

it('an outdated page is read again, and leaves the tab’s copy for the form that follows, also when it shows the same text', async () => {
  // The page before saved „Meira“ as version 6 and heard so; then the editor typed the old text back.
  sessionStorage.setItem(SAVED_KEY_PREFIX + entry, '6');
  sessionStorage.setItem(unsavedKey(USER, entry), JSON.stringify({ version: 6, data: { title: 'Upphaf' } }));
  await page(5, 'Upphaf');
  await pause();
  expect(input()).toBeNull();
  expect(container.textContent).toContain(t.singleton.opening);
  expect(router.refresh).toHaveBeenCalledOnce();
  await page(6, 'Meira');
  await pause();
  expect(input()!.value).toBe('Upphaf');
  expect(container.querySelector('[role="alert"]')!.textContent).toContain(t.editor.restoredCopy);
});

it('an answered save leaves its version in the tab, until the editor signs out', async () => {
  actions.saveDraftAction.mockResolvedValue({ ok: true, version: 6 });
  await page(5, 'Upphaf');
  await type('Meira');
  await pause(1500);
  expect(savedKey()).toBe('6');
  await act(async () => announceSignOut());
  expect(savedKey()).toBeNull();
});

it('a save answered after the editor signed out leaves nothing', async () => {
  let answer!: (result: unknown) => void;
  actions.saveDraftAction.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await page(5, 'Upphaf');
  await type('Meira');
  await pause(1500);
  expect(actions.saveDraftAction).toHaveBeenCalledOnce();
  await act(async () => announceSignOut());
  await act(async () => answer({ ok: true, version: 6 }));
  expect(savedKey()).toBeNull();
});

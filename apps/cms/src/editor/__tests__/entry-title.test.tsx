// @vitest-environment jsdom
// The browser title follows an entry's title as it is saved (Einar, 2026-12-28): not as it is typed,
// not when a save fails, and never for a single page or an introduction, which are named by their
// place in the navigation. The page's own title is the server's and is not touched.
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const actions = vi.hoisted(() => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), setSlugAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => actions);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }));

const { EntryForm } = await import('../form/EntryForm');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SERVER = 'Upphaf | Vefstjórn';
let container: HTMLDivElement;
let root: Root;
let mounted: boolean;
beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers();
  document.head.innerHTML = `<title>${SERVER}</title>`;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  mounted = true;
  vi.clearAllMocks();
});
const unmount = async () => {
  if (mounted) await act(async () => root.unmount());
  mounted = false;
};
afterEach(async () => {
  await unmount();
  container.remove();
  vi.useRealTimers();
});

const render = (props: Partial<ComponentProps<typeof EntryForm>> = {}) =>
  act(async () =>
    root.render(
      <EntryForm schemaVersion={1}
        tenant={{ id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' }}
        userId="00000000-0000-4000-8000-0000000000b1"
        entryId="00000000-0000-4000-8000-0000000000e1"
        fields={[{ key: 'title', kind: 'text', label: 'Titill', required: true }]}
        titleKey="title"
        initialData={{ title: 'Upphaf' }}
        initialVersion={3}
        {...props}
      />,
    ),
  );
const type = (text: string) =>
  act(async () => {
    const input = container.querySelector<HTMLInputElement | HTMLTextAreaElement>('#field-title')!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const pause = () => act(async () => vi.advanceTimersByTimeAsync(1500));

describe("an entry's browser title", () => {
  it('is the new title once it is saved, not while it is typed', async () => {
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 4 }).mockResolvedValueOnce({ ok: true, version: 5 }).mockResolvedValueOnce({ ok: true, version: 6 });
    await render();
    await type('Sumarhús');
    expect(document.title).toBe(SERVER);
    await pause();
    expect(document.title).toBe('Sumarhús | Vefstjórn');
    await type('');
    expect(document.title).toBe('Sumarhús | Vefstjórn');
    await pause();
    expect(document.title).toBe(`${t.entries.untitled} | Vefstjórn`);
    await type('Upphaf');
    await pause();
    expect(document.title).toBe(SERVER);
  });

  // Next.js mounts the page's title again, first in the head, when a link leads to the same entry with
  // another query (from `?restored=…`, through the search), while the form stays.
  it("is first again at each save, also after the page's own title was mounted again", async () => {
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 4 }).mockResolvedValueOnce({ ok: true, version: 5 });
    await render();
    await type('Sumarhús');
    await pause();
    const remounted = document.createElement('title');
    remounted.textContent = 'Annað heiti | Vefstjórn';
    document.head.prepend(remounted);
    expect(document.title).toBe('Annað heiti | Vefstjórn');
    // The same name as this form saved last: still the newest thing saved.
    await type('Sumarhúsið');
    await type('Sumarhús');
    await pause();
    expect(document.title).toBe('Sumarhús | Vefstjórn');
    expect(document.querySelectorAll('title')).toHaveLength(3);
  });

  it('goes with the form, leaving the page its own', async () => {
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 4 });
    await render();
    await type('Sumarhús');
    await pause();
    await unmount();
    expect(document.title).toBe(SERVER);
    expect(document.querySelectorAll('title')).toHaveLength(1);
  });

  it('stays when the save fails', async () => {
    actions.saveDraftAction.mockResolvedValue({ ok: false, code: 'unavailable' });
    await render();
    await type('Sumarhús');
    await pause();
    expect(document.title).toBe(SERVER);
  });

  it("is the newer version's title once the editor takes it", async () => {
    actions.saveDraftAction.mockResolvedValueOnce({ ok: false, code: 'version_conflict' });
    actions.loadDraftAction.mockResolvedValue({ ok: true, version: 5, data: { title: 'Þeirra titill' } });
    await render();
    await type('Minn titill');
    await pause();
    expect(document.title).toBe(SERVER);
    await act(async () => [...container.querySelectorAll('button')].find((b) => b.textContent === t.editor.resolve.reloadTheirs)!.click());
    expect(document.title).toBe('Þeirra titill | Vefstjórn');
  });

  it.each([
    ['a single page', { frame: 'page', fixedHeading: 'Um okkur' }],
    ["a list's introduction", { inline: { publish: 'Birta inngang' }, fixedHeading: 'Inngangur' }],
  ] as const)('is never the title field of %s', async (_name, props) => {
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 4 });
    await render(props);
    await type('Sumarhús');
    await pause();
    expect(actions.saveDraftAction).toHaveBeenCalledOnce();
    expect(document.title).toBe(SERVER);
  });
});

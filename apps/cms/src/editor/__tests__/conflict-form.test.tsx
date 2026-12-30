// @vitest-environment jsdom
// M2-11: the form's conflict view (spec §5.5). A stale save keeps the editor's values, shows the
// newer version's differing fields next to them, and offers "reload theirs" and "keep mine".
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { ReplacedDraft } from '../replaced';
import type { VersionComparisonProps } from '../form/VersionComparison';
import { historyPage, version } from './history-fixtures';

const actions = vi.hoisted(() => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), setSlugAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => actions);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn() , requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }));

const comparison = vi.hoisted(() => ({ props: null as unknown }));
vi.mock('../form/VersionComparison', () => ({ VersionComparison: (props: unknown) => ((comparison.props = props), null) }));

const { EntryForm } = await import('../form/EntryForm');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
/** The signed-in editor the page was rendered for (M2-17). */
const USER = '00000000-0000-4000-8000-0000000000b1';
const FIELDS = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'excerpt', kind: 'text', label: 'Inngangur', required: false, multiline: true },
];
const r = t.editor.resolve;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  // Unsaved copies stay in the tab (M2-17); each test starts with an empty one, and with no note of what was left.
  sessionStorage.clear();
  localStorage.clear();
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const $ = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector);
const alert = () => container.querySelector<HTMLElement>('[role="alert"]');
/** What the form tells the version opened, from which a restore starts. */
const opened = () => comparison.props as VersionComparisonProps;
const openVersion = async () => {
  await openHistory();
  await act(async () => document.body.querySelector<HTMLButtonElement>('.rev-open')!.click());
};
const button = (name: string) => [...document.body.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);
/** Opens the history panel (Phase C: a dialog, portalled to the body). */
const openHistory = async () => act(async () => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${t.entries.bar.history}"]`)!.click());
const pause = (ms = 1500) => act(async () => vi.advanceTimersByTimeAsync(ms));

async function type(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const HISTORY = historyPage([version('q1', '2026-11-01T09:05:00Z', { actor: '00000000-0000-4000-8000-0000000000b1', published: true })]);

/** What the read of the replaced drafts answers after „Halda minni útgáfu“. */
const loadReplaced = vi.fn<(tenantId: string, entryId: string) => Promise<ReplacedDraft[]>>(async () => []);
const keptAt = (draft_version: number): ReplacedDraft => ({ id: `copy-${draft_version}`, draft_version, reason: 'conflict', saved_at: '2026-12-27T13:58:00Z', replaced_at: '2026-12-27T14:00:00Z', expires_at: '2999-01-03T14:00:00Z' });

async function renderInConflict(theirs: Record<string, unknown> = { title: 'Þeirra titill', excerpt: 'Inngangur' }) {
  actions.saveDraftAction.mockResolvedValueOnce({ ok: false, code: 'version_conflict' });
  actions.loadDraftAction.mockResolvedValue({ ok: true, version: 5, data: theirs });
  await act(async () =>
    root.render(
      <EntryForm schemaVersion={1}
        tenant={TENANT}
        userId={USER}
        entryId={ENTRY}
        fields={FIELDS}
        titleKey="title"
        initialData={{ title: 'Upphaf', excerpt: 'Inngangur' }}
        initialVersion={3}
        history={HISTORY}
        loadReplaced={loadReplaced}
      />,
    ),
  );
  await type($<HTMLInputElement>('#field-title')!, 'Minn titill');
  await pause();
}

describe('the conflict view (M2-11)', () => {
  it('keeps the editor\'s values and shows only the differing fields, theirs next to mine', async () => {
    await renderInConflict();
    expect(actions.saveDraftAction).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'Minn titill', excerpt: 'Inngangur' }, USER, { schemaVersion: 1 });
    expect(actions.loadDraftAction).toHaveBeenCalledExactlyOnceWith(ENTRY);
    expect(alert()?.textContent).toContain(t.editor.conflict);
    expect($<HTMLInputElement>('#field-title')!.value).toBe('Minn titill');
    const rows = [...container.querySelectorAll('[data-testid="conflict-field"]')];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain('Titill');
    expect(rows[0]!.querySelector('[data-side="theirs"]')?.textContent).toContain('Þeirra titill');
    expect(rows[0]!.querySelector('[data-side="mine"]')?.textContent).toContain('Minn titill');
    expect(button(r.reloadTheirs)).toBeDefined();
    expect(button(r.keepMine)).toBeDefined();
  });

  // A10 (probe §14, 7): the notice appears at the top of the form, often far above where the editor
  // is typing; it is brought into view and takes the focus once, when it appears.
  it('brings the notice into view and focuses it when it appears', async () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      await renderInConflict();
      const notice = alert()!;
      expect(notice.textContent).toContain(t.editor.conflict);
      expect(scrolled).toEqual([notice]);
      expect(document.activeElement).toBe(notice);
      // Edits during the conflict do not move the page again.
      await type($<HTMLTextAreaElement>('#field-excerpt')!, 'Nýr inngangur');
      await pause();
      expect(scrolled).toHaveLength(1);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('shows a list field\'s values in the comparison, not its item keys', async () => {
    const LIST_FIELDS = [...FIELDS, { key: 'tags', kind: 'list', label: 'Merki', required: false, of: { key: 'tags', kind: 'text', label: 'Merki', required: true } }];
    actions.saveDraftAction.mockResolvedValueOnce({ ok: false, code: 'version_conflict' });
    actions.loadDraftAction.mockResolvedValue({ ok: true, version: 5, data: { title: 'Upphaf', tags: [{ _key: 'key-theirs-1', value: 'Brauð' }] } });
    await act(async () =>
      root.render(
        <EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={LIST_FIELDS} titleKey="title" initialData={{ title: 'Upphaf', tags: [{ _key: 'key-mine-1', value: 'Kaka' }] }} initialVersion={3} />,
      ),
    );
    await type($<HTMLInputElement>('#field-title')!, 'Upphaf!');
    await pause();
    const row = [...container.querySelectorAll('[data-testid="conflict-field"]')].find((el) => el.textContent?.includes('Merki'))!;
    expect(row.querySelector('[data-side="theirs"] dd')?.textContent).toBe('1. Brauð');
    expect(row.querySelector('[data-side="mine"] dd')?.textContent).toBe('1. Kaka');
    expect(row.textContent).not.toContain('key-');
  });

  it('the comparison follows edits made during the conflict, which are not saved yet', async () => {
    await renderInConflict();
    await type($<HTMLTextAreaElement>('#field-excerpt')!, 'Nýr inngangur');
    await pause();
    expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('[data-testid="conflict-field"]')).toHaveLength(2);
  });

  it('"keep mine" saves the editor\'s values at the newer version and clears the notice', async () => {
    await renderInConflict();
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 6 });
    await act(async () => button(r.keepMine)!.click());
    await pause(0);
    expect(actions.saveDraftAction).toHaveBeenLastCalledWith(ENTRY, 5, { title: 'Minn titill', excerpt: 'Inngangur' }, USER, { schemaVersion: 1, over: true });
    expect(alert()).toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toBe(t.editor.saved);
    expect($<HTMLInputElement>('#field-title')!.value).toBe('Minn titill');
  });

  it('WR-16: says that their draft is kept only once the save has landed and the list has that very draft', async () => {
    const said = () => container.querySelector('[data-testid="kept-over"]')?.textContent;
    loadReplaced.mockResolvedValue([keptAt(5), keptAt(2)]);
    await renderInConflict();
    expect(container.textContent).toContain('Hin útgáfan er áfram til undir „Fyrri útgáfur“ í sjö daga.');
    // The save fails: nothing was replaced, and nothing is said.
    actions.saveDraftAction.mockResolvedValueOnce({ ok: false, code: 'error' });
    await act(async () => button(r.keepMine)!.click());
    await pause(0);
    expect([loadReplaced.mock.calls.length, said()]).toEqual([0, undefined]);
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 6 });
    await act(async () => button(t.editor.retry)!.click());
    await pause(0);
    expect(actions.saveDraftAction).toHaveBeenLastCalledWith(ENTRY, 5, expect.anything(), USER, { schemaVersion: 1, over: true });
    expect(said()).toBe(t.editor.history.replaced.kept);
  });

  it.each([
    ['the list has no such draft (what it held is published already)', async () => [keptAt(4)]],
    ['the list could not be read', async () => Promise.reject(new Error('network'))],
  ])('WR-16: says nothing of a kept draft when %s', async (_name, answer) => {
    loadReplaced.mockImplementation(answer);
    await renderInConflict();
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 6 });
    await act(async () => button(r.keepMine)!.click());
    await pause(0);
    expect(loadReplaced).toHaveBeenCalledExactlyOnceWith(TENANT.id, ENTRY);
    expect(container.querySelector('[data-testid="kept-over"]')).toBeNull();
  });

  it('"reload theirs" puts their values in the form and continues from their version', async () => {
    await renderInConflict();
    await act(async () => button(r.reloadTheirs)!.click());
    expect(alert()).toBeNull();
    expect($<HTMLInputElement>('#field-title')!.value).toBe('Þeirra titill');
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 6 });
    await type($<HTMLInputElement>('#field-title')!, 'Þeirra titill, breytt');
    await pause();
    expect(actions.saveDraftAction).toHaveBeenLastCalledWith(ENTRY, 5, { title: 'Þeirra titill, breytt', excerpt: 'Inngangur' }, USER, { schemaVersion: 1 });
  });

  it('says when the versions are the same in every field', async () => {
    await renderInConflict({ title: 'Minn titill', excerpt: 'Inngangur' });
    expect(alert()?.textContent).toContain(r.same);
    expect(container.querySelectorAll('[data-testid="conflict-field"]')).toHaveLength(0);
  });

  it('when the newer version cannot be read, offers to try again and to reload the page, and keeps the values', async () => {
    actions.loadDraftAction.mockReset();
    actions.saveDraftAction.mockResolvedValueOnce({ ok: false, code: 'version_conflict' });
    actions.loadDraftAction.mockResolvedValueOnce({ ok: false, code: 'error' }).mockResolvedValueOnce({ ok: true, version: 5, data: { title: 'Þeirra titill' } });
    await act(async () =>
      root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Upphaf' }} initialVersion={3} />),
    );
    await type($<HTMLInputElement>('#field-title')!, 'Minn titill');
    await pause();
    expect(alert()?.textContent).toContain(r.loadError);
    expect(button(t.editor.reload)).toBeDefined();
    expect(button(r.keepMine)).toBeUndefined();
    expect($<HTMLInputElement>('#field-title')!.value).toBe('Minn titill');
    await act(async () => button(t.editor.retry)!.click());
    await pause(0);
    expect(button(r.keepMine)).toBeDefined();
  });

  it('the publish panel stays disabled until the conflict is resolved', async () => {
    await renderInConflict();
    const publish = () => [...container.querySelectorAll('button')].find((b) => b.textContent === t.publish.publish);
    expect(publish()?.disabled).toBe(true);
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 6 });
    await act(async () => button(r.keepMine)!.click());
    await pause(0);
    expect(publish()?.disabled).toBe(false);
  });
});

// Decision 111.2: a restore starts from the version opened, which follows the form's state.
describe('a version opened from the form', () => {
  it('knows that the form can’t save on top of what it has, and that it can again once the conflict is settled', async () => {
    await renderInConflict();
    await openVersion();
    expect(opened()).toMatchObject({ entryId: ENTRY, version: { revision_id: 'rev-q1' }, blocked: true });
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 6 });
    await act(async () => button(r.keepMine)!.click());
    await pause(0);
    expect(opened().blocked).toBe(false);
  });

  it('knows of an edit not saved yet, and saves it when asked to settle', async () => {
    await act(async () => root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Upphaf' }} initialVersion={3} history={HISTORY} />));
    await type($<HTMLInputElement>('#field-title')!, 'Óvistað');
    await openVersion();
    expect(opened().unsaved).toBe(true);
    actions.saveDraftAction.mockResolvedValueOnce({ ok: true, version: 4 });
    let settled: boolean | undefined;
    await act(async () => void (settled = await opened().settle()));
    expect(settled).toBe(true);
    expect(actions.saveDraftAction).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'Óvistað' }, USER, { schemaVersion: 1 });
    expect(opened().unsaved).toBe(false);
  });

  it('says once which version was restored, when the page was opened after a restore', async () => {
    vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
    await act(async () =>
      root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Upphaf' }} initialVersion={4} restored="2026-12-21T16:31:00Z" />),
    );
    expect([...container.querySelectorAll('[role="status"]')].map((e) => e.textContent)).toContain('Útgáfan frá 21. des. kl. 16:31 er komin í uppkastið. Birtu til að setja hana á vefinn.');
  });

  it('a form of another version of the type says so, keeps the text on the screen and offers only to load the page again', async () => {
    actions.saveDraftAction.mockResolvedValueOnce({ ok: false, code: 'outdated' });
    await act(async () => root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Upphaf' }} initialVersion={3} />));
    await type($<HTMLInputElement>('#field-title')!, 'Minn titill');
    await pause();
    expect(alert()!.textContent).toBe(`${t.editor.outdatedForm.title}${t.editor.outdatedForm.body}${t.editor.reload}`);
    expect($<HTMLInputElement>('#field-title')!.value).toBe('Minn titill');
    expect(container.textContent).toContain(t.editor.notSaved);
    await type($<HTMLInputElement>('#field-title')!, 'Minn titill, meira');
    await pause();
    expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment jsdom
// WR-05 in the form: the readiness line near the publishing controls. It is of the draft as it was
// last saved, appears only once the editor has started writing, leads to each gap, and never says
// more than a save knows: not "ready", and not an older answer over a newer one.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { Gap } from '../publish/gaps';
import type { PublicationStatusRow } from '../publish/status';

const saveDraftAction = vi.fn();
const loadDraftAction = vi.fn();
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ saveDraftAction: (...args: unknown[]) => saveDraftAction(...args), loadDraftAction: (...args: unknown[]) => loadDraftAction(...args), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }));

const { EntryForm } = await import('../form/EntryForm');
const { DEFAULT_DEBOUNCE_MS } = await import('../autosave');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const FIELDS = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'intro', kind: 'text', label: 'Inngangur', required: true, multiline: true },
  {
    key: 'programme',
    kind: 'list',
    label: 'Dagskrá',
    required: false,
    of: { key: 'programme', kind: 'group', label: 'Liður', required: true, fields: [{ key: 'heading', kind: 'text', label: 'Fyrirsögn', required: true }] },
  },
];
const PROGRAMME = [
  { _key: 'a', value: { heading: 'Setning' } },
  { _key: 'b', value: {} },
];
const missing = (n: number) => t.publish.readiness.missing.replace('{n}', String(n));
const INTRO: Gap = { code: 'invalid_type', path: ['intro'] };
const HEADING: Gap = { code: 'invalid_type', path: ['programme', 1, 'value', 'heading'] };

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sessionStorage.clear();
  saveDraftAction.mockReset();
  loadDraftAction.mockReset();
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

type Options = { data?: Record<string, unknown>; gaps?: Gap[] | null; status?: PublicationStatusRow };
async function render({ data = { title: 'Vor', programme: PROGRAMME }, gaps = [INTRO, HEADING], status }: Options = {}) {
  await act(async () =>
    root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={data} initialVersion={3} initialGaps={gaps} initialStatus={status ?? null} />),
  );
}

const line = () => container.querySelector('[data-testid="readiness"] .ready-sum');
const links = () => [...container.querySelectorAll<HTMLAnchorElement>('[data-testid="readiness"] .ready-link')];

function type(selector: string, value: string) {
  const input = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Lets the debounce pass and the save answer. */
const saved = () => act(async () => void (await vi.advanceTimersByTimeAsync(DEFAULT_DEBOUNCE_MS + 10)));

describe('the readiness line (WR-05)', () => {
  it('says how many things are missing and leads to each, by path', async () => {
    await render();
    expect(line()?.textContent).toBe(missing(2));
    // Closed until asked: one quiet sentence.
    expect(line()?.getAttribute('aria-expanded')).toBe('false');
    await act(async () => (line() as HTMLButtonElement).click());
    expect(links().map((a) => a.textContent)).toEqual(['Inngangur', 'Dagskrá 2: Fyrirsögn']);
  });

  it('opened under the bar, is open in the column too: the two are one line (a tablet turned)', async () => {
    await render();
    const under = () => container.querySelector<HTMLButtonElement>('[data-testid="readiness-under"] .ready-sum')!;
    await act(async () => under().click());
    expect(line()?.getAttribute('aria-expanded')).toBe('true');
    await act(async () => (line() as HTMLButtonElement).click());
    expect(under().getAttribute('aria-expanded')).toBe('false');
  });

  it('a link opens the list item and puts the focus in the very field', async () => {
    await render();
    await act(async () => (line() as HTMLButtonElement).click());
    const item = container.querySelector<HTMLElement>('[data-item-key="b"]')!;
    expect(item.querySelector('[data-item-body]')?.hasAttribute('hidden')).toBe(true);
    await act(async () => links()[1]!.click());
    expect(item.querySelector('[data-item-body]')?.hasAttribute('hidden')).toBe(false);
    expect(document.activeElement?.id).toBe('field-programme-b-heading');
    await act(async () => links()[0]!.click());
    expect(document.activeElement?.id).toBe('field-intro');
  });

  it('is not there on an untouched new entry, and comes with the first save, not with the first keystroke', async () => {
    const required: Gap[] = [{ code: 'invalid_type', path: ['title'] }, INTRO];
    await render({ data: {}, gaps: required });
    expect(line()).toBeNull();
    saveDraftAction.mockResolvedValue({ ok: true, version: 4, gaps: [INTRO] });
    await act(async () => type('#field-title', 'V'));
    expect(line()).toBeNull();
    await saved();
    expect(line()?.textContent).toBe(missing(1));
  });

  it('follows the last save: a field filled in is counted until its save has answered', async () => {
    await render();
    let answer!: (result: unknown) => void;
    saveDraftAction.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await act(async () => type('#field-intro', 'Nú er skrifað'));
    await saved();
    // Typed, and on its way: the line still says what the last save knew.
    expect(line()?.textContent).toBe(missing(2));
    await act(async () => answer({ ok: true, version: 4, gaps: [HEADING] }));
    expect(line()?.textContent).toBe(missing(1));
  });

  it('never says the entry is ready: with nothing against the draft it is simply not there', async () => {
    await render({ gaps: [] });
    expect(container.querySelector('[data-testid="readiness"]')).toBeNull();
    // Nor after a save that found nothing.
    saveDraftAction.mockResolvedValue({ ok: true, version: 4, gaps: [] });
    await act(async () => type('#field-intro', 'Texti'));
    await saved();
    expect(container.querySelector('[data-testid="readiness"]')).toBeNull();
    expect(container.textContent).not.toMatch(/tilbúi/i);
  });

  it('says nothing when a save answers without gaps (not known), rather than what an older save knew', async () => {
    await render();
    saveDraftAction.mockResolvedValue({ ok: true, version: 4, gaps: null });
    await act(async () => type('#field-intro', 'Texti'));
    await saved();
    expect(line()).toBeNull();
  });

  it('a save that fails changes nothing: the line stays as the last save that was made left it', async () => {
    await render();
    saveDraftAction.mockResolvedValue({ ok: false, code: 'error' });
    await act(async () => type('#field-intro', 'Texti'));
    await saved();
    expect(line()?.textContent).toBe(missing(2));
  });

  it('is gone in a conflict, and stays gone after "reload theirs" until a save of that version answers', async () => {
    await render();
    saveDraftAction.mockResolvedValue({ ok: false, code: 'version_conflict' });
    loadDraftAction.mockResolvedValue({ ok: true, version: 9, data: { title: 'Þeirra', programme: PROGRAMME } });
    await act(async () => type('#field-intro', 'Mitt'));
    await saved();
    expect(container.textContent).toContain(t.editor.conflict);
    expect(line()).toBeNull();
    const theirs = [...container.querySelectorAll('button')].find((b) => b.textContent === t.editor.resolve.reloadTheirs)!;
    await act(async () => theirs.click());
    // What this form last saved was an older draft than the one now on the screen.
    expect(line()).toBeNull();
    saveDraftAction.mockResolvedValue({ ok: true, version: 10, gaps: [INTRO] });
    await act(async () => type('#field-title', 'Þeirra, breytt'));
    await saved();
    expect(line()?.textContent).toBe(missing(1));
  });

  it('after "keep mine" says nothing of the draft before the conflict, until that save answers', async () => {
    await render();
    saveDraftAction.mockResolvedValue({ ok: false, code: 'version_conflict' });
    loadDraftAction.mockResolvedValue({ ok: true, version: 9, data: { title: 'Þeirra', programme: PROGRAMME } });
    await act(async () => type('#field-intro', 'Mitt'));
    await saved();
    let answer!: (result: unknown) => void;
    saveDraftAction.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const mine = [...container.querySelectorAll('button')].find((b) => b.textContent === t.editor.resolve.keepMine)!;
    await act(async () => mine.click());
    expect(container.textContent).not.toContain(t.editor.conflict);
    expect(line()).toBeNull();
    await act(async () => answer({ ok: true, version: 10, gaps: [HEADING] }));
    expect(line()?.textContent).toBe(missing(1));
  });

  it('steps aside for a refusal that names its fields', async () => {
    const refused = { request_id: 'q1', latest_request_id: 'q1', status: 'failed_validation', action: 'publish', latest_action: 'publish', error: { code: 'invalid_data', issues: [{ code: 'invalid_type', path: ['intro'], message: 'x' }] } } as PublicationStatusRow;
    await render({ status: refused });
    expect(container.querySelector('[data-testid="publish-refusal"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="readiness"]')).toBeNull();
  });

  it('blocks nothing: „Birta“ is there and enabled beside it', async () => {
    await render();
    const publish = [...container.querySelectorAll('button')].filter((b) => b.textContent === t.publish.publish);
    expect(publish.length).toBeGreaterThan(0);
    expect(publish.every((b) => !b.disabled)).toBe(true);
  });
});

// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const loadReferenceOptions = vi.hoisted(() => vi.fn());
vi.mock('@/editor/form/reference-loader', () => ({ loadReferenceOptions }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), setSlugAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn() , requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));

const { ReferenceField } = await import('../form/fields/ReferenceField');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { EntryForm } = await import('../form/EntryForm');
const { describeFields } = await import('../form/descriptors');
const { ReferenceCards } = await import('../form/lists/ReferenceCards');
const { MAX_QUERY_LENGTH } = await import('../entry-list-filter');
const { getType } = await import('@/modules/registry');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has the element but not its modal behaviour.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
/** The signed-in editor the page was rendered for (M2-17). */
const USER = '00000000-0000-4000-8000-0000000000b1';
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const GONE = '00000000-0000-4000-8000-0000000000a9';
const OPTIONS = [
  { id: A, type: 'event', title: 'Tónleikar', status: 'published', slug: 'tonleikar', detail: 'Harpa', media: null },
  { id: B, type: 'event', title: null, status: 'draft', slug: null, detail: null, media: null },
];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  // Unsaved copies stay in the tab (M2-17); each test starts with an empty one.
  sessionStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  loadReferenceOptions.mockResolvedValue({ ok: true, options: OPTIONS, truncated: false, facets: [] });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = async (element: ReactElement) => act(async () => root.render(<EditorTenantProvider value={TENANT}>{element}</EditorTenantProvider>));
const $ = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector);
const until = (assertion: () => void) => act(async () => vi.waitFor(assertion));
const main = () => $<HTMLButtonElement>('#field-x')!;
const describedText = () =>
  (main().getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent);
const click = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const dialog = () => document.querySelector('dialog');
const choices = () => [...dialog()!.querySelectorAll<HTMLElement>('[role="option"]')];

const field = { id: 'field-x', label: 'Tengdur viðburður', required: false, to: ['event'] as const };
const words = t.editor.cards.words;
const to = (id: string) => ({ _ref: id, _kind: 'entry' });

/** The field keeping its value, as the form does. */
async function show(initial: unknown, over: object = {}) {
  const onChange = vi.fn();
  let value = initial;
  const draw = () =>
    root.render(
      <EditorTenantProvider value={TENANT}>
        <ReferenceField
          {...field}
          {...over}
          value={value}
          onChange={(next) => {
            value = next;
            onChange(next);
            draw();
          }}
        />
      </EditorTenantProvider>,
    );
  await act(async () => draw());
  return onChange;
}

describe('ReferenceField', () => {
  it("is an empty place that opens a picker of the allowed types' entries in the form's tenant", async () => {
    await show(undefined, { required: true });
    expect(loadReferenceOptions).toHaveBeenCalledExactlyOnceWith('acme', ['event']);
    expect(main().getAttribute('aria-label')).toBe(`Tengdur viðburður: ${words.choose}`);
    expect($('[role="group"]')?.getAttribute('aria-labelledby')).toBe('field-x-label');
    expect($('#field-x-label')?.textContent).toBe('Tengdur viðburður*');
    await click(main());
    expect(choices().map((o) => o.querySelector('.entry-name')!.textContent)).toEqual(['TónleikarHarpa', `${t.entries.untitled}${t.editor.cards.unpublished}`]);
    // No entry has a picture, so none is drawn.
    expect(dialog()!.querySelector('.entry-grid')!.hasAttribute('data-plain')).toBe(true);
    expect(dialog()!.querySelector('.entry-grid .crop')).toBeNull();
  });

  it('is disabled and says so while the entries load', async () => {
    loadReferenceOptions.mockReturnValue(new Promise(() => {}));
    await show(undefined);
    expect(main().disabled).toBe(true);
    expect(main().textContent).toBe(t.editor.reference.loading);
  });

  it('stores the chosen entry as { _ref, _kind: "entry" }, shows it, and is cleared again with the focus kept', async () => {
    const onChange = await show(undefined);
    await click(main());
    await click(choices()[0]!);
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === words.choose)!);
    expect(onChange).toHaveBeenLastCalledWith(to(A));
    expect(main().getAttribute('aria-label')).toBe(`Tengdur viðburður: Tónleikar. ${words.replace}`);
    expect(main().textContent).toContain('TónleikarHarpa');
    expect(describedText()).toEqual([]);
    await click($(`[aria-label="${words.remove}: Tengdur viðburður"]`)!);
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    expect(main().getAttribute('aria-label')).toBe(`Tengdur viðburður: ${words.choose}`);
    expect(document.activeElement).toBe(main());
  });

  it('marks the entry already chosen in the picker', async () => {
    await show(to(A));
    await click(main());
    expect(choices().map((o) => o.getAttribute('aria-disabled'))).toEqual(['true', null]);
  });

  it('shows pictures when the entries have them', async () => {
    loadReferenceOptions.mockResolvedValue({ ok: true, options: [{ ...OPTIONS[0], media: A }, OPTIONS[1]], truncated: false, facets: [] });
    await show(to(B));
    // This one has none of its own: its frame stays, as in the picker.
    expect($('.refc-picture .crop')).not.toBeNull();
    await click(main());
    expect(dialog()!.querySelectorAll('.entry-grid .crop')).toHaveLength(2);
  });

  it('hints that an unpublished target must be published first', async () => {
    await show(to(B));
    expect(describedText()).toEqual([t.editor.reference.unpublished]);
  });

  it('keeps a stored reference the entries do not hold, shown as missing, until the editor decides', async () => {
    const onChange = await show(to(GONE));
    expect($('.entry-gone')?.textContent).toBe(t.editor.reference.missing);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes no longer search than the server answers', async () => {
    await show(undefined);
    await click(main());
    expect(dialog()!.querySelector('input')!.maxLength).toBe(MAX_QUERY_LENGTH);
  });

  describe('with more entries than the field has read', () => {
    const PAST = { ...OPTIONS[0]!, id: GONE, title: 'Aftarlega', detail: null };
    const answers = (over: (ask: Record<string, unknown>) => unknown) =>
      loadReferenceOptions.mockImplementation(async (_slug: string, _types: string[], ask?: Record<string, unknown>) => (ask ? over(ask) : { ok: true, options: OPTIONS, truncated: true, facets: [] }));
    const found = (...options: unknown[]) => ({ ok: true, options, truncated: false, facets: [] });
    const asks = () => loadReferenceOptions.mock.calls.flatMap(([, , ask]) => (ask ? [ask] : []));
    const typed = (text: string) =>
      act(async () => {
        const input = dialog()!.querySelector('input')!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const pressed = (name: string) => click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === name)!);
    const titles = () => choices().map((o) => o.querySelector('.entry-title')!.textContent);
    /** Past the pause after the last key, and its answer. */
    const searched = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 230))));
    const none = () => !dialog()!.querySelector<HTMLElement>('[role="note"]')!.hidden;

    it('names the one it holds, asked for by its id', async () => {
      answers(() => found(PAST));
      await show(to(GONE));
      expect(asks()).toEqual([{ ids: [GONE] }]);
      expect(main().textContent).toContain('Aftarlega');
    });

    it('says it is gone only when that answer has come, and nothing when it fails', async () => {
      answers(() => found());
      await show(to(GONE));
      expect($('.entry-gone')?.textContent).toBe(t.editor.reference.missing);
      await act(async () => root.unmount());
      root = createRoot(container);
      answers(() => ({ ok: false, code: 'error' }));
      await show(to(GONE));
      expect($('.entry-gone')).toBeNull();
      expect($('[role="alert"]')?.textContent).toBe(t.editor.reference.loadError);
      answers(() => found(PAST));
      await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.editor.retry)!);
      expect($('[role="alert"]')).toBeNull();
      expect(main().textContent).toContain('Aftarlega');
    });

    it('searches them all on the server, once the typing pauses, and what is chosen there is known to the field', async () => {
      answers(() => found(PAST));
      const onChange = await show(undefined);
      await click(main());
      expect(titles()).toEqual(['Tónleikar', t.entries.untitled]);
      await typed('aft');
      await typed('  aftar  lega ');
      // Nothing is said to be missing while the answer is on its way.
      expect(none()).toBe(false);
      expect(dialog()!.querySelector('[role="status"]')?.textContent).toBe(t.editor.reference.loading);
      await searched();
      expect(titles()).toEqual(['Aftarlega']);
      expect(asks()).toEqual([{ q: 'aftar lega', facet: '', page: 1 }]);
      await click(choices()[0]!);
      await pressed(words.choose);
      expect(onChange).toHaveBeenLastCalledWith(to(GONE));
      expect(main().textContent).toContain('Aftarlega');
      // Known from the picker: not asked for again.
      expect(asks()).toHaveLength(1);
    });

    it('drops an answer to an earlier question', async () => {
      const waiting = new Map<string, (r: unknown) => void>();
      answers((ask) => new Promise((resolve) => waiting.set(String(ask.q), resolve)));
      await show(undefined);
      await click(main());
      await typed('a');
      await until(() => expect(waiting.has('a')).toBe(true));
      await typed('ab');
      await until(() => expect(waiting.has('ab')).toBe(true));
      await act(async () => waiting.get('ab')!(found(PAST)));
      await act(async () => waiting.get('a')!(found(OPTIONS[0])));
      expect(titles()).toEqual(['Aftarlega']);
      // The first page again, unasked, when the search is cleared.
      await typed('');
      expect(titles()).toEqual(['Tónleikar', t.entries.untitled]);
    });

    it('says when nothing is found, and that a search failed, with a way to try again', async () => {
      answers(() => found());
      await show(undefined);
      await click(main());
      await typed('ekkert');
      await searched();
      expect(none()).toBe(true);
      answers(() => ({ ok: false, code: 'error' }));
      await typed('bilun');
      await searched();
      expect(dialog()!.querySelector('[role="alert"]')?.textContent).toContain(t.editor.reference.loadError);
      expect(none()).toBe(false);
      expect(choices()).toEqual([]);
      answers(() => found(PAST));
      await pressed(t.editor.retry);
      await searched();
      expect(titles()).toEqual(['Aftarlega']);
      expect(dialog()!.querySelector('[role="alert"]')).toBeNull();
    });

    it('„Sýna fleiri“ brings the next page with the ones before it, and goes on from the first new one', async () => {
      answers((ask) => ({ ...found(...OPTIONS, PAST), truncated: ask.page === 5 }));
      await show(undefined);
      await click(main());
      await pressed(t.library.more);
      await searched();
      expect(titles()).toEqual(['Tónleikar', t.entries.untitled, 'Aftarlega']);
      expect(asks()).toEqual([{ q: '', facet: '', page: 2 }]);
      expect(document.activeElement).toBe(choices()[2]);
      expect([...dialog()!.querySelectorAll('button')].some((b) => b.textContent === t.library.more)).toBe(false);
    });

    const has = (name: string) => [...dialog()!.querySelectorAll('button')].some((b) => b.textContent === name);

    it('leaves the focus in the search when the typing goes on before the next page has come', async () => {
      answers((ask) => (ask.page === 2 ? new Promise(() => {}) : found(...OPTIONS, PAST)));
      await show(undefined);
      await click(main());
      await pressed(t.library.more);
      await act(async () => dialog()!.querySelector('input')!.focus());
      await typed('aftar');
      await searched();
      expect(choices()).toHaveLength(3);
      expect(document.activeElement).toBe(dialog()!.querySelector('input'));
    });

    it('leaves the focus on the categories when one is chosen before the next page has come', async () => {
      loadReferenceOptions.mockImplementation(async (_slug: string, _types: string[], ask?: { page?: number }) =>
        ask?.page === 2 ? new Promise(() => {}) : ask ? found(...OPTIONS, PAST) : { ok: true, options: OPTIONS, truncated: true, facets: ['Harpa'] },
      );
      await show(undefined);
      await click(main());
      await pressed(t.library.more);
      const select = dialog()!.querySelector('select')!;
      await act(async () => {
        select.focus();
        select.value = 'Harpa';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await searched();
      // The category is part of the question the server is asked.
      expect(asks().at(-1)).toEqual({ q: '', facet: 'Harpa', page: 1 });
      expect(choices()).toHaveLength(3);
      expect(document.activeElement).toBe(select);
    });

    it('does not say that there is none while there are more to show', async () => {
      answers((ask) => ({ ...found(), truncated: ask.page === 1 }));
      await show(undefined);
      await click(main());
      await typed('ekkert');
      await searched();
      expect(has(t.library.more)).toBe(true);
      expect(none()).toBe(false);
      await pressed(t.library.more);
      await searched();
      expect(has(t.library.more)).toBe(false);
      expect(none()).toBe(true);
    });

    it('keeps what is shown when a later page fails, and goes on from there once it comes', async () => {
      answers(() => ({ ok: false, code: 'error' }));
      await show(undefined);
      await click(main());
      await pressed(t.library.more);
      await searched();
      expect(dialog()!.querySelector('[role="alert"]')?.textContent).toContain(t.editor.reference.loadError);
      expect(titles()).toEqual(['Tónleikar', t.entries.untitled]);
      expect(has(t.library.more)).toBe(false);
      answers(() => found(...OPTIONS, PAST));
      await pressed(t.editor.retry);
      await searched();
      expect(asks().map((ask) => ask.page)).toEqual([2, 2]);
      expect(document.activeElement).toBe(choices()[2]);
    });

    it('says on the last page that only a search reaches the rest', async () => {
      answers((ask) => ({ ...found(...OPTIONS, PAST), truncated: true, page: ask.page }));
      await show(undefined);
      await click(main());
      const capped = t.entries.capped.replace('{n}', '1000');
      for (let page = 2; page <= 5; page += 1) {
        expect(dialog()!.textContent).not.toContain(capped);
        await pressed(t.library.more);
        await searched();
      }
      expect(asks().map((ask) => ask.page)).toEqual([2, 3, 4, 5]);
      expect(dialog()!.textContent).toContain(capped);
      expect(has(t.library.more)).toBe(false);
    });

    // An entry past the first page is judged with the ones that were read, not left out of the count.
    const TWIN = { ...PAST, title: 'Tónleikar', slug: 'tonleikar-2', media: GONE };

    it('shows the address and the picture of one from past the first page', async () => {
      answers(() => found(TWIN));
      await show(to(GONE));
      expect(main().textContent).toContain('/tonleikar-2');
      expect($('.refc-picture .crop')).not.toBeNull();
    });

    it('shows its address on a card of a list too', async () => {
      answers(() => found(TWIN));
      await render(<ReferenceCards {...field} of={{ kind: 'reference', label: 'Viðburður', to: ['event'] } as never} value={[{ _key: 'k1', value: to(GONE) }]} onChange={() => {}} />);
      await until(() => expect($('.entry-name')?.textContent).toContain('/tonleikar-2'));
    });

    it('shows the pictures of what a search found', async () => {
      answers(() => found(TWIN));
      await show(undefined);
      await click(main());
      expect(dialog()!.querySelector('.entry-grid .crop')).toBeNull();
      await typed('tónl');
      await searched();
      expect(dialog()!.querySelectorAll('.entry-grid .crop')).toHaveLength(1);
    });
  });

  it('shows a failed load as an alert with a retry that loads again, and keeps what is stored', async () => {
    loadReferenceOptions.mockResolvedValueOnce({ ok: false, code: 'error' });
    const onChange = await show(to(A));
    expect($('[role="alert"]')?.textContent).toBe(t.editor.reference.loadError);
    expect(main().disabled).toBe(true);
    expect(describedText()).toEqual([t.editor.reference.loadError]);
    // Nothing is claimed of what is stored.
    expect($('.refc .entry-name')?.textContent).toBe('–');
    await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.editor.retry)!);
    expect(loadReferenceOptions).toHaveBeenCalledTimes(2);
    expect($('[role="alert"]')).toBeNull();
    expect(main().textContent).toContain('Tónleikar');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('says the session expired when the load answers auth, and when it throws, the generic error', async () => {
    loadReferenceOptions.mockResolvedValueOnce({ ok: false, code: 'auth' });
    await show(undefined);
    expect($('[role="alert"]')?.textContent).toBe(t.editor.signedOut);
    await act(async () => root.unmount());
    root = createRoot(container);
    loadReferenceOptions.mockRejectedValueOnce(new Error('network'));
    await show(undefined);
    expect($('[role="alert"]')?.textContent).toBe(t.editor.reference.loadError);
  });
});

describe('EntryForm with a reference field', () => {
  it("renders the demo event's related field as a picker over events (describeFields passes `to`)", async () => {
    const fields = describeFields(getType('demo', 'event')!);
    expect(fields.find((f) => f.key === 'related')).toMatchObject({ kind: 'reference', to: ['event'] });
    await render(
      <EntryForm schemaVersion={1}
        tenant={TENANT}
        userId={USER}
        entryId={ENTRY}
        fields={fields}
        titleKey="title"
        initialData={{ title: 'a', related: { _ref: A, _kind: 'entry' } }}
        initialVersion={1}
      />,
    );
    await until(() => expect($<HTMLButtonElement>('#field-related')?.disabled).toBe(false));
    expect(loadReferenceOptions).toHaveBeenCalledWith('acme', ['event']);
    expect($('#field-related')?.textContent).toContain('Tónleikar');
  });

  it('passes no `to` for other kinds', () => {
    expect(describeFields(getType('demo', 'event')!).filter((f) => f.kind !== 'reference').every((f) => !('to' in f))).toBe(true);
  });
});

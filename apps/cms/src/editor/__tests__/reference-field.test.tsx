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
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn() , requestRedeliverAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));

const { ReferenceField } = await import('../form/fields/ReferenceField');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { EntryForm } = await import('../form/EntryForm');
const { describeFields } = await import('../form/descriptors');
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

  it('does not call it missing when the entries were cut short, and the picker says they were', async () => {
    loadReferenceOptions.mockResolvedValue({ ok: true, options: OPTIONS, truncated: true, facets: [] });
    await show(to(GONE));
    expect($('.entry-gone')).toBeNull();
    expect(main().textContent).toContain(t.editor.reference.notListed);
    await click(main());
    expect(dialog()!.textContent).toContain(t.editor.reference.truncated);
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

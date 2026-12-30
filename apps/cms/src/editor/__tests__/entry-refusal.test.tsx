// @vitest-environment jsdom
// R16 in the form: a refused publish names its fields in a strip under the bar, with a link to
// each, and each field it names gets the error look and its line. What can't be named keeps today's
// sentence. Nothing shows an issue's message or a value (S25).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';
import type { PublicationStatusRow } from '../publish/status';

vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn() , requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }));

const { EntryForm } = await import('../form/EntryForm');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const FIELDS = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'kind', kind: 'select', label: 'Tegund færslu', required: true, options: [{ value: 'a', label: 'A' }] },
  { key: 'gallery', kind: 'list', label: 'Fleiri myndir', required: false, of: { key: 'gallery', kind: 'text', label: 'Mynd', required: true } },
];
const r = t.publish.refusal;

const refused = (error: unknown): PublicationStatusRow =>
  ({ request_id: 'q1', latest_request_id: 'q1', status: 'failed_validation', action: 'publish', latest_action: 'publish', error }) as PublicationStatusRow;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sessionStorage.clear();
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

async function render(initialStatus: PublicationStatusRow) {
  await act(async () =>
    root.render(
      <EntryForm schemaVersion={1}
        tenant={TENANT}
        userId={USER}
        entryId={ENTRY}
        fields={FIELDS}
        titleKey="title"
        initialData={{ title: 'Frétt', gallery: [{ _key: 'k1', value: 'x' }, { _key: 'k2', value: null }] }}
        initialVersion={1}
        initialStatus={initialStatus}
      />,
    ),
  );
}

describe('a refused publish in the form (R16)', () => {
  it('names the fields in the strip, each a link, and marks each field with its line', async () => {
    await render(refused({ code: 'invalid_data', issues: [{ code: 'invalid_type', path: ['gallery', 1, 'value'], message: 'Expected string, received null' }, { code: 'invalid_type', path: ['kind'], message: 'SECRET' }] }));
    const strip = container.querySelector('[data-testid="publish-refusal"]')!;
    expect(strip.textContent).toContain(t.publish.invalid);
    expect(strip.textContent).toContain(r.countMany.replace('{n}', '2'));
    expect([...strip.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Tegund færslu', '#field-kind'],
      ['Fleiri myndir 2', '#field-gallery'],
    ]);
    expect(container.querySelector('[data-field="kind"]')?.hasAttribute('data-refused')).toBe(true);
    expect(container.querySelector('[data-testid="refusal-kind"]')?.textContent).toBe(r.required);
    expect(container.querySelector('[data-testid="refusal-gallery"]')?.textContent).toBe(r.emptyItem.replace('{n}', '2'));
    expect(container.querySelector('[data-field="title"]')?.hasAttribute('data-refused')).toBe(false);
    // Only the second item of the list is marked, by its key.
    expect([...container.querySelectorAll('[data-field="gallery"] li')].map((li) => li.hasAttribute('data-refused'))).toEqual([false, true]);
    expect(container.querySelector('[data-field="gallery"] li[data-refused]')?.getAttribute('data-item-key')).toBe('k2');
    expect(container.textContent).not.toContain('SECRET');
    expect(container.textContent).not.toContain('Expected string');
  });

  it('follows a named item when it moves, and names it no more once removed', async () => {
    await render(refused({ code: 'invalid_data', issues: [{ code: 'invalid_type', path: ['gallery', 1, 'value'], message: 'x' }, { code: 'invalid_type', path: ['kind'], message: 'x' }] }));
    const items = () => [...container.querySelectorAll<HTMLElement>('[data-field="gallery"] li')];
    // Move the empty item up: the mark and the number go with it.
    const up = items()[1]!.querySelector<HTMLButtonElement>(`button[aria-label="${t.editor.list.moveUp.replace('{item}', 'Mynd 2')}"]`)!;
    await act(async () => up.click());
    expect(items().map((li) => li.hasAttribute('data-refused'))).toEqual([true, false]);
    expect(container.querySelector('[data-testid="refusal-gallery"]')?.textContent).toBe(r.emptyItem.replace('{n}', '1'));
    expect([...container.querySelectorAll('.refusal-link')].map((a) => a.textContent)).toContain('Fleiri myndir 1');
    // Remove it: the list is named no more.
    const remove = items()[0]!.querySelector<HTMLButtonElement>(`button[aria-label="${t.editor.list.remove.replace('{item}', 'Mynd 1')}"]`)!;
    await act(async () => remove.click());
    expect(container.querySelector('[data-testid="refusal-gallery"]')).toBeNull();
    expect([...container.querySelectorAll('.refusal-link')].map((a) => a.textContent)).toEqual(['Tegund færslu']);
  });

  it('keeps today\'s sentence for what it cannot name', async () => {
    await render(refused({ code: 'asset_missing' }));
    expect(container.querySelector('[data-testid="publish-refusal"]')?.textContent).toContain(t.publish.missingImageDetail);
    expect(container.querySelector('.refusal-link')).toBeNull();
    expect(container.querySelector('[data-refused]')).toBeNull();
  });
});

describe('a text over its limit, noticed and refused (WR-03, R16)', () => {
  const g = t.editor.guide;
  const LIMITED = [
    { key: 'title', kind: 'text', label: 'Titill', required: true, max: 10 },
    { key: 'lead', kind: 'text', label: 'Inngangur', required: false, max: 10 },
    { key: 'film', kind: 'video', label: 'Myndband', required: false, still: 'optional' as const },
    { key: 'facts', kind: 'group', label: 'Staðreyndir', required: false, fields: [{ key: 'client', kind: 'text', label: 'Verkkaupi', required: false, max: 5 }] },
    { key: 'slogans', kind: 'list', label: 'Slagorð', required: false, view: 'lines' as const, of: { key: 'slogans', kind: 'text', label: 'Slagorð', required: true, max: 5 } },
  ];
  const DATA = {
    title: 'a'.repeat(12),
    lead: 'a'.repeat(13),
    film: { url: 'https://vimeo.com/1', title: 'a'.repeat(205), still: null },
    facts: { client: 'a'.repeat(7) },
    slogans: [{ _key: 'k', value: 'a'.repeat(9) }],
  };
  const renderLimited = (initialStatus: PublicationStatusRow | null) =>
    act(async () => root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={LIMITED} titleKey="title" initialData={DATA} initialVersion={1} initialStatus={initialStatus} />));
  const refusal = (...paths: (string | number)[][]) => refused({ code: 'invalid_data', issues: paths.map((path) => ({ code: 'too_big', path })) });
  const amber = (key: string) => [...container.querySelectorAll(`[data-field="${key}"] .fnote`)].map((n) => n.textContent);
  const red = (key: string) => container.querySelector(`[data-testid="refusal-${key}"]`)?.textContent ?? null;
  const over = (n: number, max: number) => g.overMany.replace('{n}', String(n)).replace('{max}', String(max));
  const tooLong = (n: number, max: number) => r.tooLongByMany.replace('{n}', String(n)).replace('{max}', String(max));
  /** The ids of the fields that carry the mark: each mark stands in the frame of its own. */
  const marked = () => [...container.querySelectorAll('[data-refused-here]')].map((mark) => mark.parentElement!.querySelector('[id^="field-"]')?.id.replace(/-(label|end|notice)$/, '') ?? mark.parentElement!.id);
  async function type(id: string, value: string) {
    const input = document.getElementById(id) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value);
    await act(async () => input.dispatchEvent(new Event('input', { bubbles: true })));
  }

  it('has its notice until a refusal names the excess, and then only the refusal says it', async () => {
    await renderLimited(null);
    expect([amber('title'), amber('lead'), amber('film')]).toEqual([[over(2, 10)], [over(3, 10)], [over(5, 200)]]);
    await act(async () => root.unmount());
    root = createRoot(container);
    await renderLimited(refusal(['title'], ['lead'], ['film', 'title']));
    expect([red('title'), red('lead'), red('film')]).toEqual([tooLong(2, 10), tooLong(3, 10), tooLong(5, 200)]);
    expect([amber('title'), amber('lead'), amber('film')]).toEqual([[], [], []]);
  });

  it('is never said twice while the text is shortened, and is gone once it is within the limit', async () => {
    await renderLimited(refusal(['lead'], ['slogans', 0, 'value']));
    await type('field-lead', 'a'.repeat(12));
    expect([red('lead'), amber('lead')]).toEqual([tooLong(2, 10), []]);
    await type('field-lead', 'a'.repeat(10));
    expect([red('lead'), amber('lead')]).toEqual([null, []]);
    expect(container.querySelector('[data-field="lead"]')!.hasAttribute('data-refused')).toBe(false);
    // The other text it named is still over: the strip names that one alone.
    expect([...container.querySelectorAll('.refusal-link')].map((a) => a.textContent)).toEqual(['Slagorð 1']);
  });

  it('takes the strip with it when it was the last thing refused, and the readiness line speaks again', async () => {
    await act(async () =>
      root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={LIMITED} titleKey="title" initialData={DATA} initialVersion={1} initialGaps={[{ code: 'too_big', path: ['title'] }, { code: 'too_big', path: ['lead'] }]} initialStatus={refusal(['lead'])} />),
    );
    const strip = () => container.querySelector('[data-testid="publish-refusal"]');
    const readiness = () => container.querySelector('[data-testid="readiness"]');
    const draft = () => container.querySelector('[data-testid="pub-draft"]')!.textContent;
    expect(strip()).not.toBeNull();
    expect(readiness()).toBeNull();
    expect(draft()).toContain(t.publish.controls.fieldsOne.replace('{n}', '1'));
    await type('field-lead', 'a'.repeat(10));
    expect(strip()).toBeNull();
    expect(readiness()).not.toBeNull();
    // Nor does the draft's line go on saying that it cannot be published.
    expect(draft()).not.toContain(t.publish.invalid.replace(/:\s*$/, ''));
    expect(draft()).not.toContain(t.publish.controls.fieldsOne.replace('{n}', '1'));
    // Over it again: the refusal is true again.
    await type('field-lead', 'a'.repeat(11));
    expect(strip()).not.toBeNull();
  });

  it('a link to a line of a list goes to its text, not to its handle', async () => {
    await renderLimited(refusal(['slogans', 0, 'value']));
    await act(async () => container.querySelector<HTMLAnchorElement>('.refusal-link')!.click());
    expect(document.activeElement?.tagName).toBe('TEXTAREA');
    expect(document.activeElement?.closest('[data-item-key]')?.getAttribute('data-item-key')).toBe('k');
  });

  it('is what the control is described by, also where the notice has stepped aside', async () => {
    await renderLimited(refusal(['title'], ['lead'], ['film', 'title'], ['slogans', 0, 'value']));
    const said = (id: string) =>
      (document.getElementById(id)!.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((ref) => document.getElementById(ref)?.textContent)
        .join(' ');
    expect(said('field-title')).toBe(tooLong(2, 10));
    expect(said('field-lead')).toBe(tooLong(3, 10));
    expect(said('field-film-title')).toBe(tooLong(5, 200));
    expect(said('field-slogans')).toContain(r.tooLong);
    // The frame draws nothing more for it, and a field that is not refused has none.
    expect(container.querySelectorAll('.refusal-line')).toHaveLength(4);
    expect(document.getElementById('field-facts-client')!.getAttribute('aria-describedby')).not.toContain('refusal');
  });

  it('marks what its line is about inside a group, of every kind a group can hold', async () => {
    const of: FieldDescriptor = { key: 'x', kind: 'text', label: 'Atriði', required: true };
    const inner: FieldDescriptor[] = [
      { key: 'line1', kind: 'text', label: 'Lína 1', required: true, max: 5 },
      { key: 'line2', kind: 'text', label: 'Lína 2', required: true },
      { key: 'kind', kind: 'select', label: 'Tegund', required: true, options: [{ value: 'a', label: 'A' }] },
      { key: 'body', kind: 'richText', label: 'Texti', required: true },
      { key: 'to', kind: 'link', label: 'Tengill', required: true },
      { key: 'film', kind: 'video', label: 'Myndband', required: true, still: 'optional' as const },
      { key: 'lines', kind: 'list', view: 'lines' as const, label: 'Línur', required: false, of },
      { key: 'rows', kind: 'list', label: 'Raðir', required: true, min: 2, of },
    ];
    const data = { title: 'a', card: { line1: 'a'.repeat(9), to: { entry: { type: 'x', id: ENTRY } }, lines: [{ _key: 'l1', value: 'a' }, { _key: 'l2', value: 'b' }], rows: [{ _key: 'r1', value: 'a' }, { _key: 'r2', value: 'b' }] } };
    const at = async (...paths: (string | number)[][]) => {
      await act(async () => root.unmount());
      root = createRoot(container);
      await act(async () =>
        root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={[LIMITED[0]!, { key: 'card', kind: 'group', label: 'Spjald', required: false, fields: inner }]} titleKey="title" initialData={data} initialVersion={1} initialStatus={refused({ code: 'invalid_data', issues: paths.map((path) => ({ code: 'invalid_type', path: ['card', ...path] })) })} />),
      );
      await act(async () => vi.advanceTimersByTime(50));
      return [marked(), [...container.querySelectorAll('li[data-refused]')].map((li) => li.getAttribute('data-item-key'))];
    };
    for (const key of ['line2', 'kind', 'body', 'film', 'rows']) expect(await at([key]), key).toEqual([[`field-card-${key}`], []]);
    // A link to an entry has no control, only its words.
    await at(['to']);
    expect(container.querySelector('[data-refused-here]')!.parentElement!.textContent).toBe(`Tengill${t.editor.entryLink}`);
    expect(await at(['film', 'url'])).toEqual([['field-card-film-url'], []]);
    expect((await at(['lines', 1, 'value']))[1]).toEqual(['l2']);
    expect(await at(['rows', 1, 'value'])).toEqual([['field-card-rows-r2'], ['r2']]);
    // Two at once: the group says the first, so the first alone is marked and described by it.
    expect((await at(['line2'], ['kind']))[0]).toEqual(['field-card-line2']);
    expect(document.getElementById('field-card-line2')!.getAttribute('aria-describedby')).toContain('field-card-refusal-0');
    expect(document.getElementById('field-card-kind')!.getAttribute('aria-describedby') ?? '').not.toContain('refusal');
  });

  it('is what a rich text is described by too', async () => {
    const fields = [LIMITED[0]!, { key: 'body', kind: 'richText', label: 'Texti', required: true }];
    await act(async () =>
      root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={fields} titleKey="title" initialData={{ title: 'a' }} initialVersion={1} initialStatus={refused({ code: 'invalid_data', issues: [{ code: 'invalid_type', path: ['body'] }] })} />),
    );
    await act(async () => vi.advanceTimersByTime(50));
    const text = document.getElementById('field-body')!;
    expect(text.getAttribute('contenteditable')).toBe('true');
    expect(document.getElementById(text.getAttribute('aria-describedby')!)!.textContent).toBe(r.required);
  });

  it('keeps the notice where the refusal does not say which text or by how much, and in a field it names for something else or not at all', async () => {
    await renderLimited(refused({ code: 'invalid_data', issues: [{ code: 'custom', path: ['lead'] }, { code: 'too_big', path: ['facts', 'client'] }, { code: 'too_big', path: ['slogans', 0, 'value'] }] }));
    expect(red('lead')).toBe(r.generic);
    expect(amber('lead')).toEqual([over(3, 10)]);
    expect(amber('title')).toEqual([over(2, 10)]);
    // The refusal names the group and the list; the notice is what says where in them.
    expect(amber('facts')).toEqual([over(2, 5)]);
    // It is marked, and not described by the line as well, which would say it twice.
    expect(marked()).toEqual(['field-facts-client']);
    expect(document.getElementById('field-facts-client')!.getAttribute('aria-describedby')).not.toContain('refusal');
    expect(red('slogans')).toBe(r.tooLong);
    expect(amber('slogans')).toEqual([`Slagorð 1: ${over(4, 5)}`]);
  });
});

// @vitest-environment jsdom
// R16 in the form: a refused publish names its fields in a strip under the bar, with a link to
// each, and each field it names gets the error look and its line. What can't be named keeps today's
// sentence. Nothing shows an issue's message or a value (S25).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { PublicationStatusRow } from '../publish/status';

vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn() , requestRedeliverAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));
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
      <EntryForm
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

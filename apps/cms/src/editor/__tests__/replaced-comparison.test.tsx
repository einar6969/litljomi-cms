// @vitest-environment jsdom
// A replaced draft beside the draft, and the way back to it (§5.5, WR-16): bound to what was shown, as a
// restore is, and every way it can end.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompareReplacedResult, TakeBackDraftResult } from '@/app/(editor)/t/[tenant]/actions';
import { t } from '@/i18n/is';
import type { ReplacedComparisonProps } from '../form/ReplacedComparison';

const actions = vi.hoisted(() => ({ compare: vi.fn<(...args: unknown[]) => Promise<unknown>>(), take: vi.fn<(...args: unknown[]) => Promise<unknown>>() }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ compareReplacedAction: actions.compare, takeBackDraftAction: actions.take, compareRevisionAction: vi.fn(), restoreRevisionAction: vi.fn() }));
const { ReplacedComparison } = await import('../form/ReplacedComparison');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = t.editor.history;
const r = h.replaced;
const FIELDS = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'intro', kind: 'text', label: 'Inngangur', required: false },
];
const answer = (version: Record<string, unknown>, draft: Record<string, unknown>, draftVersion = 7): CompareReplacedResult => ({ ok: true, draftVersion, schemaVersion: 3, dropsFields: false, version, draft, files: {}, entries: {} });

let container: HTMLDivElement;
let root: Root;
let props: ReplacedComparisonProps;
beforeEach(() => {
  actions.compare.mockReset();
  actions.take.mockReset();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  props = {
    tenantSlug: 'acme', entryId: 'entry', fields: FIELDS, settle: vi.fn(async () => true), unsaved: false, blocked: false, publishing: false, onBusyChange: vi.fn(), onTaken: vi.fn(),
    copy: { id: 'copy', draft_version: 4, reason: 'conflict', saved_at: '2026-12-21T16:31:00Z', replaced_at: '2026-12-21T17:00:00Z', expires_at: '2026-12-28T17:00:00Z' },
  };
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const show = async (over: Partial<ReplacedComparisonProps> = {}) => {
  props = { ...props, ...over };
  await act(async () => root.render(<ReplacedComparison {...props} />));
};
const open = async (result: CompareReplacedResult, over: Partial<ReplacedComparisonProps> = {}) => {
  actions.compare.mockResolvedValue(result);
  await show(over);
};
const text = () => container.textContent ?? '';
const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name);
const click = (name: string) => act(async () => button(name)!.click());
const alert = () => container.querySelector('[role="alert"]')?.textContent;
const taking = (result: TakeBackDraftResult) => actions.take.mockResolvedValue(result);

describe('a replaced draft', () => {
  it('shows what differs from the draft, says nothing of the site, and what becomes of the draft', async () => {
    await open(answer({ title: 'Mitt', intro: 'x' }, { title: 'Þeirra', intro: 'x' }));
    expect(container.querySelectorAll('[data-testid="version-field"]')).toHaveLength(1);
    expect(text()).toContain('Mitt');
    expect(text()).toContain(h.inDraft);
    expect(text()).not.toContain(h.onSite);
    expect(text()).toContain(h.sameInBoth.replace('{fields}', 'Inngangur'));
    expect(text()).toContain(r.safe);
  });

  it('is taken back at the versions the comparison was made at', async () => {
    await open(answer({ title: 'Mitt' }, { title: 'Þeirra' }));
    taking({ ok: true, version: 8 });
    await click(r.take);
    expect(actions.take).toHaveBeenCalledExactlyOnceWith('entry', 'copy', 7, 3);
    expect(props.onTaken).toHaveBeenCalledExactlyOnceWith('copy');
    expect(props.onBusyChange).toHaveBeenLastCalledWith(true);
  });

  it('a colleague\'s save meanwhile stops it, and what stands now is read before it can be tried again', async () => {
    await open(answer({ title: 'Mitt' }, { title: 'Þeirra' }));
    taking({ ok: false, code: 'version_conflict' });
    await click(r.take);
    expect(alert()).toBe(h.conflict);
    expect(button(r.take)).toBeUndefined();
    actions.compare.mockResolvedValue(answer({ title: 'Mitt' }, { title: 'Þriðja' }, 8));
    await click(h.conflictReload);
    expect(text()).toContain('Þriðja');
    taking({ ok: true, version: 9 });
    await click(r.take);
    expect(actions.take).toHaveBeenLastCalledWith('entry', 'copy', 8, 3);
  });

  it('says that it is no longer kept, when it is opened and when it is taken back, and offers nothing', async () => {
    await open({ ok: false, code: 'gone' });
    expect([alert(), container.querySelector('button')]).toEqual([r.gone, null]);
    await act(async () => root.unmount());
    root = createRoot(container);
    await open(answer({ title: 'Mitt' }, { title: 'Þeirra' }));
    taking({ ok: false, code: 'gone' });
    await click(r.take);
    expect([alert(), container.querySelector('button')]).toEqual([r.gone, null]);
    expect(props.onTaken).not.toHaveBeenCalled();
  });

  it('offers nothing where the draft is the same already', async () => {
    await open(answer({ title: 'a' }, { title: 'a', intro: '' }));
    expect(text()).toBe(r.same);
  });

  it('waits for edits, a publication, and never goes over edits that could not be saved', async () => {
    const off = () => button(r.take)?.getAttribute('aria-disabled');
    await open(answer({ title: 'a' }, { title: 'b' }), { publishing: true });
    expect([off(), text().includes(h.publishing)]).toEqual(['true', true]);
    await show({ publishing: false, unsaved: true });
    expect(button(h.saving)!.getAttribute('aria-disabled')).toBe('true');
    await show({ unsaved: false, settle: async () => false, entryId: 'other' });
    expect([button(r.take), alert()]).toEqual([undefined, t.editor.error]);
    expect(actions.take).not.toHaveBeenCalled();
  });

  it('after an answer that never came it reads before it sends again: made already, it says so and sends nothing', async () => {
    await open(answer({ title: 'Mitt' }, { title: 'Þeirra' }));
    actions.take.mockRejectedValue(new Error('network'));
    await click(r.take);
    expect(alert()).toBe(r.failed);
    actions.compare.mockResolvedValue(answer({ title: 'Mitt' }, { title: 'Mitt' }, 8));
    await click(h.retry);
    expect(actions.take).toHaveBeenCalledTimes(1);
    expect(props.onTaken).toHaveBeenCalledExactlyOnceWith('copy');
  });

  it('signed out: a way to sign in, and it is read again on the way back', async () => {
    await open(answer({ title: 'Mitt' }, { title: 'Þeirra' }));
    taking({ ok: false, code: 'auth' });
    await click(r.take);
    expect([alert(), container.querySelector('a')!.getAttribute('href')]).toEqual([h.signedOut, '/login']);
    await act(async () => void window.dispatchEvent(new Event('focus')));
    expect(button(r.take)).toBeDefined();
  });
});

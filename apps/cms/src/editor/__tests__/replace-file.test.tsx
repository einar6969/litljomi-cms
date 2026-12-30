// @vitest-environment jsdom
// „Skipta um skrá“ (editor/media/ReplaceFile.tsx; MD-02).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { ReplacePlan } from '../media/replace';

const actions = vi.hoisted(() => ({ replacePlanAction: vi.fn(), replaceFileAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/replace-actions', () => actions);
const publish = vi.hoisted(() => ({ requestPublishSeveralAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => publish);
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('../report-friction', () => ({ reportPublishRefused: vi.fn() }));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const { ReplaceFile } = await import('../media/ReplaceFile');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const r = t.library.replace;
const card = (id: string) => ({ id, kind: 'image', filename: `${id}.jpg`, width: 10, height: 10, bytes: 1000, thumbUrl: null });
const plan = (n: number): ReplacePlan => ({
  from: card('old'),
  to: card('new'),
  uses: Array.from({ length: n }, (_, i) => ({ entryId: `e${i}`, title: `Frétt ${i}`, typeLabel: 'Frétt', href: `/e${i}`, state: { label: 'Á vefnum', tone: 'ok' as const } })),
});
const done = (id: string, group: 'ready' | 'more' = 'ready') => ({ id, version: 2, title: id, typeLabel: null, href: `/${id}`, group, fieldLabels: {} });

let container: HTMLDivElement;
let root: Root;
const closed = vi.fn();
beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  closed.mockReset();
  for (const fn of Object.values(actions)) fn.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const open = () => act(async () => root.render(<ReplaceFile tenantId="t" tenantSlug="x" from="old" to="new" onClosed={closed} />));
const text = () => document.body.textContent ?? '';
const button = (name: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent === name)!;

describe('ReplaceFile', () => {
  it('shows the files and every entry it would change, and changes nothing until it is confirmed', async () => {
    actions.replacePlanAction.mockResolvedValue({ ok: true, plan: plan(2) });
    await open();
    for (const words of ['old.jpg', 'new.jpg', 'Frétt 0', 'Frétt 1', 'Skipt verður um hana í 2 færslum', r.siteLater]) expect(text()).toContain(words);
    expect(actions.replaceFileAction).not.toHaveBeenCalled();
  });

  it('goes on past one that could not be changed and names it, asking for ten at a time', async () => {
    actions.replacePlanAction.mockResolvedValue({ ok: true, plan: plan(12) });
    actions.replaceFileAction
      .mockResolvedValueOnce({ ok: true, replaced: { done: [done('e0'), done('e1', 'more')], failed: [{ entryId: 'e2', reason: 'outdated' }] } })
      .mockRejectedValueOnce(new Error('offline'));
    await open();
    await act(async () => button(r.confirm).click());
    expect(actions.replaceFileAction.mock.calls.map((c) => c[3].length)).toEqual([10, 2]);
    expect(document.querySelector('[data-testid="replace-result"]')!.textContent).toBe('Skipt var um skrá í 2 færslum');
    expect([...document.querySelectorAll('[data-testid="replace-failed"] li b')].map((b) => b.textContent)).toEqual(['Frétt 2']);
    // No answer came for the last two: they may have the new file, so neither is claimed.
    const unknown = document.querySelector('[data-testid="replace-unknown"]')!;
    expect([...unknown.querySelectorAll('li .err')].map((e) => e.textContent)).toEqual([t.publish.several.unknown, t.publish.several.unknown]);
    expect([...unknown.querySelectorAll('li b')].map((b) => b.textContent)).toEqual(['Frétt 10', 'Frétt 11']);
    expect(document.querySelectorAll('[data-testid="several-ready"] li')).toHaveLength(1);
    expect(publish.requestPublishSeveralAction).not.toHaveBeenCalled();
  });

  it('claims neither when the only answer was lost, and the page behind is read again', async () => {
    actions.replacePlanAction.mockResolvedValue({ ok: true, plan: plan(1) });
    actions.replaceFileAction.mockRejectedValue(new Error('offline'));
    await open();
    await act(async () => button(r.confirm).click());
    expect(document.querySelector('[data-testid="replace-result"]')!.textContent).toBe(t.publish.several.unknown);
    expect(text()).not.toContain(r.kept);
    expect(text()).not.toContain(r.none);
    await act(async () => button(r.close).click());
    expect(closed).toHaveBeenCalledWith(true);
  });

  it('says that the sign-in has expired, not only that nothing was saved', async () => {
    actions.replacePlanAction.mockResolvedValue({ ok: true, plan: plan(1) });
    actions.replaceFileAction.mockResolvedValue({ ok: false, code: 'auth' });
    await open();
    await act(async () => button(r.confirm).click());
    expect(document.querySelector('[data-testid="replace-failed"] .err')!.textContent).toBe(t.editor.signedOut);
  });

  it('says so when no draft uses the file, and offers no replacement', async () => {
    actions.replacePlanAction.mockResolvedValue({ ok: true, plan: plan(0) });
    await open();
    expect(text()).toContain(r.unused);
    expect(button(r.confirm)).toBeUndefined();
  });

  it('offers another try when the entries could not be read', async () => {
    actions.replacePlanAction.mockResolvedValueOnce({ ok: false, code: 'error' }).mockResolvedValue({ ok: true, plan: plan(1) });
    await open();
    expect(text()).toContain(r.loadFailed);
    await act(async () => button(t.editor.retry).click());
    expect(text()).toContain('Frétt 0');
  });
});

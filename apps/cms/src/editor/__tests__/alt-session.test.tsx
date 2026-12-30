// @vitest-environment jsdom
// The alt-text session (editor/media/AltSession.tsx; MD-01, decision 116) and the entries it offers (editor/publish/PublishSeveral.tsx).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { AltItem, AltRound } from '../media/alt-round';
import type { SeveralEntry } from '../publish/several';

const actions = vi.hoisted(() => ({ altRoundAction: vi.fn(), answerAltAction: vi.fn(), altEntriesAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/alt-actions', () => actions);
const publish = vi.hoisted(() => ({ requestPublishSeveralAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => publish);
const status = vi.hoisted(() => ({ rows: [] as object[] }));
vi.mock('@/lib/supabase/browser', () => ({
  createBrowserEditorClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ in: async () => ({ data: status.rows, error: null }) }) }) }) }),
}));
vi.mock('../report-friction', () => ({ reportPublishRefused: vi.fn(), reportUploadRejected: vi.fn(), reportPageError: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/' }));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));

const { AltSession } = await import('../media/AltSession');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const s = t.library.alts;
const item = (n: number, more: Partial<AltItem> = {}): AltItem => ({
  entryId: `e${n}`, path: '$."image"', assetId: `a${n}`, title: `Frétt ${n}`, typeLabel: 'Frétt', place: 'Aðalmynd', href: `/t/x/news/e${n}`,
  state: { label: 'Á vefnum', tone: 'ok' }, thumbUrl: null, defaultAlt: null, ...more,
});
const entry = (n: number, group: SeveralEntry['group'] = 'ready'): SeveralEntry => ({ id: `e${n}`, version: 4, title: `Frétt ${n}`, typeLabel: 'Frétt', href: `/t/x/news/e${n}`, group, fieldLabels: {} });

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  for (const fn of [...Object.values(actions), ...Object.values(publish), router.push]) fn.mockReset();
  actions.answerAltAction.mockResolvedValue({ ok: true });
  actions.altEntriesAction.mockResolvedValue({ ok: true, entries: [] });
  status.rows = [];
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const open = (initial: AltRound) => act(async () => root.render(<AltSession tenantId="t" tenantSlug="x" libraryHref="/t/x/assets" initial={initial} />));
const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name)!;
const press = (name: string) => act(async () => button(name).click());
const area = () => container.querySelector('textarea')!;
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area(), text);
    area().dispatchEvent(new Event('input', { bubbles: true }));
  });
const shown = () => container.textContent ?? '';
const said = () => actions.answerAltAction.mock.calls.map(([, use, answer]) => [use.entryId, answer]);

describe('AltSession', () => {
  it('saves each answer before the next image, as a text or a decoration, and a skipped one not at all', async () => {
    await open({ items: [item(1), item(2), item(3)], waiting: 3 });
    expect(button(s.save).disabled).toBe(true);
    expect(shown()).toContain(s.readsNothing);
    await type('  Rúgbrauð \n á borði ');
    expect(shown()).toContain('„Mynd: Rúgbrauð á borði“');
    await press(s.save);
    expect(shown()).toContain('Frétt 2');
    await press(s.decorative);
    await press(s.skip);
    expect(said()).toEqual([['e1', { alt: 'Rúgbrauð á borði' }], ['e2', { decorative: true }]]);
    expect(container.querySelector('h1')!.textContent).toBe('2 myndir yfirfarnar');
    expect(shown()).toContain('1 bíður enn.');
    expect(document.activeElement).toBe(container.querySelector('h1'));
    expect(button(s.again)).toBeDefined();
  });

  it("starts from the file's own alt text, says so, and saves it when it is accepted", async () => {
    await open({ items: [item(1, { defaultAlt: 'Ofn' })], waiting: 1 });
    expect(area().value).toBe('Ofn');
    expect(shown()).toContain(s.fromLibrary);
    await press(s.saveLast);
    expect(said()).toEqual([['e1', { alt: 'Ofn' }]]);
  });

  it("offers the text just written at the same file's next use in the round, which another file does not get", async () => {
    await open({ items: [item(1, { assetId: 'a' }), item(2, { assetId: 'b' }), item(3, { assetId: 'a' })], waiting: 3 });
    await type('Ofn');
    await press(s.save);
    expect(area().value).toBe('');
    await press(s.skip);
    expect(area().value).toBe('Ofn');
  });

  it('stays at the image with the words when the save fails', async () => {
    actions.answerAltAction.mockResolvedValue({ ok: false, code: 'error' });
    await open({ items: [item(1), item(2)], waiting: 2 });
    await type('Ofn');
    await press(s.save);
    expect(area().value).toBe('Ofn');
    expect(shown()).toContain('Frétt 1');
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(s.failed);
  });

  it('goes on when somebody else has answered, says so with the words that were not saved, and does not count it as reviewed', async () => {
    actions.answerAltAction.mockResolvedValueOnce({ ok: false, code: 'gone', waiting: 1 });
    await open({ items: [item(1), item(2)], waiting: 2 });
    await type('Ofn');
    await press(s.save);
    expect(shown()).toContain('Frétt 2');
    expect(shown()).toContain(`${s.gone} ${s.goneNext}`);
    expect(shown()).toContain('Ekki vistað: „Ofn“');
    await type('Borð');
    await press(s.saveLast);
    expect(container.querySelector('h1')!.textContent).toBe('1 mynd yfirfarin');
  });

  it.each([['the last image', s.saveLast], ['„Hætta í bili“', s.stop]])('at %s too: the end says the text was not saved, and an image that only moved still waits', async (_at, name) => {
    actions.answerAltAction.mockResolvedValue({ ok: false, code: 'gone', waiting: 1 });
    await open({ items: [item(1)], waiting: 1 });
    await type('Ofn');
    await press(name);
    expect(container.querySelector('h1')!.textContent).toBe(s.title);
    expect(shown()).toContain('1 mynd bíður alt-texta.');
    expect(shown()).toContain(s.gone);
    expect(shown()).not.toContain(s.goneNext);
    expect(shown()).toContain('Ekki vistað: „Ofn“');
    expect(shown()).not.toContain(s.done);
    expect(button(s.nextFew)).toBeDefined();
  });

  it.each([0, 1])('does not say that all is saved over a text that was not, after one that was (%i waiting)', async (waiting) => {
    actions.answerAltAction.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, code: 'gone', waiting });
    await open({ items: [item(1), item(2)], waiting: 2 });
    await type('Ofn');
    await press(s.save);
    await type('Borð');
    await press(s.saveLast);
    expect(container.querySelector('h1')!.textContent).toBe('1 mynd yfirfarin');
    expect(container.querySelector('.lede')!.textContent).toBe(waiting === 0 ? s.noneWait : '1 bíður enn.');
    expect(shown()).toContain('Ekki vistað: „Borð“');
  });

  const lede = () => container.querySelector('.lede')!.textContent;
  const gone = { ok: false, code: 'gone', waiting: 1 };

  // The notice of the last answer is gone by then; what was not saved is not (2026-12-30).
  it.each([
    ['„Hætta í bili“', () => press(s.stop)],
    ['„Sleppa“', () => press(s.skip)],
    ['a later answer that is saved', () => press(s.decorative)],
  ])('ended by %s after a text that was not saved: says so, and not that all is saved', async (_how, end) => {
    actions.answerAltAction.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(gone);
    await open({ items: [item(1), item(2), item(3)], waiting: 3 });
    await type('Ofn');
    await press(s.save);
    await type('Borð');
    await press(s.save);
    await end();
    expect(container.querySelector('h1')!.textContent).toMatch(/yfirfarnar?|yfirfarin/);
    expect(lede()).not.toMatch(/vistað/i);
    expect(shown()).toContain('Ekki vistað: „Borð“');
    expect(shown()).not.toContain('Ekki vistað: „Ofn“');
  });

  it('does not say it over what was typed and then let pass, a failed decoration, or in the round after', async () => {
    actions.answerAltAction.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, code: 'error' });
    await open({ items: [item(1), item(2), item(3)], waiting: 3 });
    await press(s.decorative);
    await press(s.decorative);
    await press(s.skip);
    await type('Stóll');
    await press(s.skip);
    expect(lede()).toBe('2 bíða enn.');
    expect(shown()).toContain('Ekki vistað: „Stóll“');
    // Both are asked about again. Until each is answered, it is still not so; then it is.
    actions.altRoundAction.mockResolvedValue({ ok: true, round: { items: [item(2), item(3)], waiting: 2 } });
    await press(s.again);
    expect(shown()).not.toContain(t.editor.notSaved);
    await press(s.decorative);
    await press(s.stop);
    expect(lede()).toBe('1 bíður enn.');
    actions.altRoundAction.mockResolvedValue({ ok: true, round: { items: [item(3)], waiting: 1 } });
    await press(s.nextFew);
    await type('Stóll');
    await press(s.saveLast);
    expect(lede()).toBe(`${s.noneWait} ${s.allSaved}`);
    expect(shown()).not.toContain(t.editor.notSaved);
  });

  // An image before it was removed: it stands one place nearer, and another where it stood.
  it("keeps an image's unsaved text when another that took its place in the list is saved", async () => {
    const inList = (n: number, at: number) => item(n, { entryId: 'e1', path: `$."images"[${at}]` });
    actions.answerAltAction.mockResolvedValueOnce({ ok: false, code: 'gone', waiting: 2 });
    await open({ items: [inList(1, 2)], waiting: 2 });
    await type('Ofn');
    await press(s.saveLast);
    actions.altRoundAction.mockResolvedValue({ ok: true, round: { items: [inList(1, 1), inList(2, 2)], waiting: 2 } });
    await press(s.nextFew);
    await press(s.skip);
    await type('Borð');
    await press(s.saveLast);
    expect(lede()).toBe('1 bíður enn.');
    expect(shown()).toContain('Ekki vistað: „Ofn“');
    expect(shown()).not.toContain('Ekki vistað: „Borð“');
  });

  it('„Hætta í bili“ with nothing saved still ends with what was not', async () => {
    await open({ items: [item(1), item(2)], waiting: 2 });
    await type('Ofn');
    await press(s.skip);
    await press(s.stop);
    expect(router.push).not.toHaveBeenCalled();
    expect(shown()).toContain('Ekki vistað: „Ofn“');
  });

  it('gives no text the reason of another answer', async () => {
    actions.answerAltAction.mockResolvedValue(gone);
    await open({ items: [item(1), item(2)], waiting: 2 });
    await type('Stóll');
    await press(s.skip);
    await press(s.decorative);
    expect(shown()).toContain('Ekki vistað: „Stóll“');
    expect(shown()).not.toContain(s.gone);
  });

  it('says that all is saved when it is: after a retry, and with an image let pass untouched', async () => {
    actions.answerAltAction.mockResolvedValueOnce({ ok: false, code: 'error' });
    await open({ items: [item(1), item(2)], waiting: 2 });
    await type('Ofn');
    await press(s.save);
    await press(s.save);
    await press(s.skip);
    expect(lede()).toBe(`1 bíður enn. ${s.rest}`);
    expect(shown()).not.toContain(t.editor.notSaved);
  });

  it('says as little of a decoration that found no place', async () => {
    actions.answerAltAction.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, code: 'gone', waiting: 0 });
    await open({ items: [item(1), item(2)], waiting: 2 });
    await press(s.decorative);
    await press(s.decorative);
    expect(container.querySelector('.lede')!.textContent).toBe(s.noneWait);
    expect(shown()).toContain(s.gone);
    expect(shown()).not.toContain(t.editor.notSaved);
  });

  it('does not answer the next image for a key held down or a double click', async () => {
    await open({ items: [item(1, { defaultAlt: 'Ofn' }), item(2, { defaultAlt: 'Borð' }), item(3)], waiting: 3 });
    const enter = (repeat: boolean) => act(async () => void area().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true })));
    await enter(false);
    await enter(true);
    expect(said()).toEqual([['e1', { alt: 'Ofn' }]]);
    for (const name of [s.save, s.decorative, s.skip]) await act(async () => void button(name).dispatchEvent(new MouseEvent('click', { detail: 2, bubbles: true, cancelable: true })));
    expect(said()).toHaveLength(1);
    expect(shown()).toContain('Frétt 2');
  });

  it('gives the end the focus when every image was let pass', async () => {
    await open({ items: [item(1)], waiting: 1 });
    await press(s.skip);
    expect(document.activeElement).toBe(container.querySelector('h1'));
  });

  it('„Hætta í bili“ saves what was typed; with nothing answered it goes back to the library', async () => {
    await open({ items: [item(1), item(2)], waiting: 2 });
    await press(s.stop);
    expect(router.push).toHaveBeenCalledWith('/t/x/assets');
    await type('Ofn');
    await press(s.stop);
    expect(said()).toEqual([['e1', { alt: 'Ofn' }]]);
    expect(container.querySelector('h1')!.textContent).toBe('1 mynd yfirfarin');
  });

  it('brings the next ten past the ones skipped', async () => {
    actions.altRoundAction.mockResolvedValue({ ok: true, round: { items: [item(9)], waiting: 12 } });
    await open({ items: [item(1), item(2)], waiting: 14 });
    await press(s.skip);
    await type('Ofn');
    await press(s.saveLast);
    await press(s.next);
    expect(actions.altRoundAction).toHaveBeenCalledWith('x', [{ entryId: 'e1', path: '$."image"' }]);
    expect(shown()).toContain('Frétt 9');
  });
});

describe('the entries at the round’s end', () => {
  const row = (n: number, more: object = {}) => ({
    request_id: `r${n}`, latest_request_id: `r${n}`, latest_action: 'publish', tenant_id: 't', entry_id: `e${n}`, action: 'publish', status: 'pending', error: null, requested_at: '2026-12-30T12:00:00Z',
    release_number: null, release_status: null, omitted: false, missing_assets: null, site_count: 1, sites_notified: 0, sites_live_ok: 0, sites_not_confirmed: 0, retries_exhausted: false,
    live_retrying: false, nothing_checked: false, sites_check_pending: 0, sites_check_unconfirmed: 0, ...more,
  });
  const live = { status: 'committed', release_number: 3, release_status: 'delivered', sites_notified: 1, sites_live_ok: 1 };
  async function finish(entries: SeveralEntry[]) {
    actions.altEntriesAction.mockResolvedValue({ ok: true, entries });
    await open({ items: [item(1)], waiting: 1 });
    await type('Ofn');
    await press(s.saveLast);
  }
  const part = (id: string) => container.querySelector(`[data-testid="several-${id}"]`);

  it('publishes nothing by itself, and only the chosen entries that hold nothing else', async () => {
    publish.requestPublishSeveralAction.mockResolvedValue([{ id: 'e2', answer: { requestId: 'r2' } }]);
    await finish([entry(1), entry(2), entry(3, 'more'), entry(4, 'unpublished')]);
    expect(publish.requestPublishSeveralAction).not.toHaveBeenCalled();
    expect(part('ready')!.querySelectorAll('li')).toHaveLength(2);
    for (const apart of ['more', 'unpublished']) {
      expect(part(apart)!.querySelector('input')).toBeNull();
      expect(part(apart)!.querySelector('a')).not.toBeNull();
    }
    await act(async () => part('ready')!.querySelector('input')!.click());
    await press('Birta 1 færslu');
    expect(publish.requestPublishSeveralAction).toHaveBeenCalledWith([{ id: 'e2', version: 4 }]);
  });

  it('says „á leiðinni“ until each has its own proof, and names the refused one first', async () => {
    publish.requestPublishSeveralAction.mockResolvedValue([
      { id: 'e1', answer: { requestId: 'r1' } },
      { id: 'e2', answer: { requestId: 'r2' } },
      { id: 'e3', answer: { error: 'version_conflict' } },
    ]);
    status.rows = [row(1), row(2)];
    await finish([entry(1), entry(2), entry(3)]);
    await press('Birta 3 færslur');
    const heading = () => part('results')!.querySelector('h2')!.textContent;
    expect(heading()).toBe('2 á leiðinni, 1 birtist ekki');
    const first = part('results')!.querySelector('li')!;
    expect(first.textContent).toContain('Frétt 3');
    expect(first.textContent).toContain(t.publish.several.unchanged);
    status.rows = [row(1, live), row(2)];
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(heading()).toBe('1 á vefnum, 1 á leiðinni, 1 birtist ekki');
    status.rows = [row(1, live), row(2, live)];
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(heading()).toBe('2 á vefnum, 1 birtist ekki');
  });

  it('takes the focus to the results after each send', async () => {
    publish.requestPublishSeveralAction.mockResolvedValue([]);
    await finish([entry(1), entry(2)]);
    await act(async () => part('ready')!.querySelector('input')!.click());
    await press('Birta 1 færslu');
    await act(async () => part('ready')!.querySelector('input')!.click());
    await press('Birta 1 færslu');
    expect(document.activeElement).toBe(part('results')!.querySelector('h2'));
  });

  it('claims neither a publish nor an unchanged site when no answer came', async () => {
    publish.requestPublishSeveralAction.mockRejectedValue(new Error('offline'));
    await finish([entry(1)]);
    await press('Birta 1 færslu');
    expect(part('results')!.querySelector('h2')!.textContent).toBe('Ekki tókst að staðfesta birtingu 1 færslu.');
    expect(part('results')!.textContent).toContain(t.publish.several.unknown);
    expect(part('results')!.textContent).not.toContain(t.publish.several.unchanged);
  });
});

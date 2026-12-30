// @vitest-environment jsdom
// „Fyrri útgáfur“ (decision 111): the rows by day, who, the newest one's state, the repeats opened in
// place, a version opened in the same panel and the way back to its row, and „Sýna eldri“. What each row
// says is history-rows.test.ts's; the comparison has its own.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { HistoryNames } from '../form/publisher-loader';
import type { VersionComparisonProps } from '../form/VersionComparison';
import type { HistoryCursor, HistoryPage } from '../history';
import type { ReplacedDraft } from '../replaced';
import { historyPage, NOT_CONFIRMED, repeat, requestRow, version, withdrawal } from './history-fixtures';

const comparison = vi.hoisted(() => ({ props: null as unknown }));
vi.mock('../form/VersionComparison', () => ({
  VersionComparison: (props: unknown) => ((comparison.props = props), <div data-testid="comparison" />),
}));

const draftComparison = vi.hoisted(() => ({ props: null as unknown }));
vi.mock('../form/ReplacedComparison', () => ({
  ReplacedComparison: (props: unknown) => ((draftComparison.props = props), <div data-testid="draft-comparison" />),
}));

const { NOBODY_YET, RevisionHistory } = await import('../form/RevisionHistory');
const { holdHistory, withOlder } = await import('../form/history-rows');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = t.editor.history;
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const FIELDS = [{ key: 'title', kind: 'text', label: 'Titill', required: true }];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00Z') });
  comparison.props = null;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const NEWER = version('b', '2026-12-22T13:58:00Z', { actor: 'jona', published: true });
const OLDER = version('a', '2026-12-10T18:18:00Z', { first: true, fields: null });
const NAMES: HistoryNames = { publishers: [{ id: 'jona', name: 'Jóna Jónsdóttir', litljomi: false }], savedBy: null, draftVersion: null };

const dialog = () => document.body.querySelector<HTMLDialogElement>('dialog')!;
const rows = () => [...document.body.querySelectorAll<HTMLElement>('[data-testid="revision"]')];
const by = (row: Element) => row.querySelector('[data-testid="revision-by"]')!.textContent;
const button = (name: string) => [...document.body.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);
const click = (element: HTMLElement | undefined) => act(async () => element!.click());
const props = () => comparison.props as VersionComparisonProps;

type Options = Partial<Parameters<typeof RevisionHistory>[0]> & { page?: HistoryPage; names?: (before: HistoryCursor | null) => Promise<HistoryNames | null>; older?: (before: HistoryCursor) => Promise<HistoryPage> };
async function render({ page = historyPage([NEWER, OLDER]), names = async () => NAMES, older = async () => historyPage([]), ...over }: Options = {}) {
  const readPublishers = vi.fn(async (_slug: string, _entry: string, before: HistoryCursor | null = null) => names(before));
  const loadOlder = vi.fn(older);
  // The form keeps what was read, outside the panel.
  const Form = () => {
    const [history, setHistory] = useState(() => holdHistory(page));
    const [people, setPeople] = useState(NOBODY_YET);
    const [open, setOpen] = useState(true);
    return (
      <>
        <button data-testid="toggle" onClick={() => setOpen(!open)} />
        {open ? (
          <RevisionHistory
            sub="Bryggjuhús" onClosed={() => setOpen(false)} tenantSlug="acme" entryId={ENTRY} fields={FIELDS} settle={async () => true} unsaved={false} blocked={false} publishing={false}
            userId="me" history={history} request={requestRow('b')} siteRow={null} version={7} people={people} onPeople={setPeople}
            loadOlder={loadOlder} onOlder={(before, more) => setHistory((held) => withOlder(held, before, more))} readPublishers={readPublishers} {...over}
          />
        ) : null}
      </>
    );
  };
  await act(async () => root.render(<Form />));
  return { readPublishers, loadOlder, toggle: () => click(document.body.querySelector<HTMLElement>('[data-testid="toggle"]')!) };
}

describe('the list', () => {
  it('names each day once, by the Reykjavík calendar, over its rows: the time, what changed and who', async () => {
    await render({ page: historyPage([version('d', '2026-12-23T00:05:00Z'), version('c', '2026-12-22T23:55:00Z', { actor: 'jona' }), OLDER]) });
    expect([...document.body.querySelectorAll('.hist-day')].map((d) => [d.querySelector('h3')!.textContent, d.querySelectorAll('li').length])).toEqual([['23. desember', 1], ['22. desember', 1], ['10. desember', 1]]);
    expect(rows().map((r) => r.querySelector('time')!.textContent)).toEqual(['00:05', '23:55', '18:18']);
    expect(rows()[0]!.textContent).toContain('Breytt: Titill');
    expect(rows().map(by)).toEqual(['Þú birtir', 'Jóna Jónsdóttir birti', 'Þú birtir']);
    expect(dialog().querySelector('h2')!.textContent).toBe(h.title);
    expect(dialog().querySelector('.dlg-title .help')!.textContent).toBe('Bryggjuhús');
  });

  it('a version is one button named by its time and described by its row; a withdrawal is none, and has the name alone', async () => {
    await render({ page: historyPage([withdrawal('c', '2026-12-24T10:00:00Z', { actor: 'own' }), NEWER]), names: async () => ({ publishers: [...NAMES.publishers, { id: 'own', name: null, litljomi: true }], savedBy: null, draftVersion: null }) });
    const [off, on] = rows();
    expect(off!.querySelector('button')).toBeNull();
    expect(by(off!)).toBe('Litljómi');
    const buttons = [...on!.querySelectorAll('button')];
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Opna útgáfuna frá 22. des. kl. 13:58']);
    expect(document.getElementById(buttons[0]!.getAttribute('aria-describedby')!)!.textContent).toBe('Breytt: TitillJóna Jónsdóttir birti');
  });

  it('the newest row alone carries the state, the one under it when it was last confirmed while that is open', async () => {
    await render({ page: historyPage([NEWER, { ...OLDER, confirmed_at: '2026-12-10T18:19:00Z' }]), request: requestRow('b', { ...NOT_CONFIRMED, live_retrying: true }) });
    const [first, second] = rows();
    expect(first!.textContent).toContain(t.publish.controls.retrying);
    expect(first!.textContent).toContain(h.retryingDetail);
    expect(second!.textContent).toContain('Síðast staðfest á vefnum 10. des. kl. 18:19');
    expect(document.body.querySelectorAll('[data-testid="version-state"]')).toHaveLength(1);
  });

  it('repeats open in place under their version, by a button of their own', async () => {
    await render({ page: historyPage([repeat('d', '2026-12-23T09:12:00Z', { actor: 'jona', published: true }), repeat('c', '2026-12-22T14:02:00Z'), { ...NEWER, published: false }]), request: requestRow('d') });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.textContent).toContain(h.current);
    const fold = button('Birt aftur óbreytt 2 sinnum, síðast 23. des. kl. 09:12')!;
    const list = document.getElementById(fold.getAttribute('aria-controls')!)!;
    expect([fold.getAttribute('aria-expanded'), list.hidden]).toEqual(['false', true]);
    await click(fold);
    expect([fold.getAttribute('aria-expanded'), list.hidden]).toEqual(['true', false]);
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['23. des. kl. 09:12Jóna Jónsdóttir birti', '14:02Þú birtir']);
    expect(document.querySelector('[data-testid="comparison"]')).toBeNull();
  });

  it('says so when the entry has never been published', async () => {
    const { readPublishers } = await render({ page: historyPage([]) });
    expect(dialog().textContent).toContain(h.empty);
    expect(rows()).toHaveLength(0);
    expect(readPublishers).not.toHaveBeenCalled();
  });
});

describe('the names', () => {
  it('the line is empty until they are read; one without a name, or no longer an editor, is „Annar ritstjóri“', async () => {
    let answer: (names: HistoryNames) => void = () => undefined;
    const page = historyPage(['jona', 'nameless', 'gone'].map((actor, i) => version(actor, `2026-12-2${2 - i}T10:00:00Z`, { actor })));
    const { readPublishers, toggle } = await render({ page, names: () => new Promise((resolve) => (answer = resolve)) });
    expect(rows().map(by)).toEqual(['\u00a0', '\u00a0', '\u00a0']);
    await act(async () => answer({ publishers: [...NAMES.publishers, { id: 'nameless', name: null, litljomi: false }], savedBy: null, draftVersion: null }));
    expect(rows().map(by)).toEqual(['Jóna Jónsdóttir birti', 'Annar ritstjóri birti', 'Annar ritstjóri birti']);
    await toggle();
    await toggle();
    expect(rows().map(by)[0]).toBe('Jóna Jónsdóttir birti');
    expect(readPublishers).toHaveBeenCalledExactlyOnceWith('acme', ENTRY, null);
  });

  it('a read that fails says „Annar ritstjóri“, and the next opening asks again', async () => {
    let answer: HistoryNames | null = null;
    const { readPublishers, toggle } = await render({ names: async () => answer });
    expect(by(rows()[0]!)).toBe('Annar ritstjóri birti');
    answer = NAMES;
    await toggle();
    await toggle();
    expect(by(rows()[0]!)).toBe('Jóna Jónsdóttir birti');
    expect(readPublishers).toHaveBeenCalledTimes(2);
  });

  it('asks nothing when the reader did everything; asks for whoever else saved the draft last, and names them only while that is so', async () => {
    const draft = (saved_by: string) => ({ version: 7, saved_at: '2026-12-22T15:00:00Z', saved_by });
    const mine = await render({ page: historyPage([OLDER], { draft: draft('me') }) });
    expect(mine.readPublishers).not.toHaveBeenCalled();
    // The draft in the form, and the one the answer speaks of.
    for (const [at, said, savedBy] of [[7, 7, 'Birkir Valsson'], [8, 7, null], [7, 8, null]] as const) {
      await act(async () => root.unmount());
      root = createRoot(container);
      const { readPublishers } = await render({ page: historyPage([OLDER], { draft: draft('birkir') }), names: async () => ({ publishers: [], savedBy: 'Birkir Valsson', draftVersion: said }), version: at });
      expect(readPublishers).toHaveBeenCalledOnce();
      await click(button('Opna útgáfuna frá 10. des. kl. 18:18'));
      expect(props().savedBy).toBe(savedBy);
    }
  });
});

describe('a version opened', () => {
  it('is in the same panel under its own heading, which takes the focus; the way back leads to its row', async () => {
    await render();
    const row = button('Opna útgáfuna frá 10. des. kl. 18:18');
    await click(row);
    expect(dialog().querySelector('h2')!.textContent).toBe('Útgáfan frá 10. des. kl. 18:18');
    expect(document.activeElement).toBe(dialog().querySelector('h2'));
    expect(dialog().querySelector('.dlg-title .help')!.textContent).toBe('Þú birtir');
    expect(dialog().querySelector<HTMLElement>('.hist')!.hidden).toBe(true);
    expect(props()).toMatchObject({ tenantSlug: 'acme', entryId: ENTRY, version: { id: 'a', revision_id: 'rev-a' }, fields: FIELDS, site: 'proven' });
    // An older version has no state of its own.
    expect(dialog().querySelector('.dlg-body > .pill')).toBeNull();
    await click(dialog().querySelector<HTMLElement>('.dlg-back')!);
    expect(document.querySelector('[data-testid="comparison"]')).toBeNull();
    expect(document.activeElement).toBe(row);
    expect(dialog().querySelector('h2')!.textContent).toBe(h.title);
  });

  it('the newest says its state under the heading', async () => {
    await render();
    await click(button('Opna útgáfuna frá 22. des. kl. 13:58'));
    expect(dialog().querySelector('.dlg-body > .pill')!.textContent).toBe(h.current);
  });

  it('says of a withdrawal that its time was chosen beforehand', async () => {
    const readSetAhead = vi.fn(async () => new Set(['w']) as ReadonlySet<string>);
    await render({ page: historyPage([withdrawal('w', '2026-12-24T10:00:00Z', { actor: 'jona' }), withdrawal('v', '2026-12-20T10:00:00Z', { actor: 'jona' }), OLDER]), readSetAhead });
    expect(rows().slice(0, 2).map(by)).toEqual([`Jóna Jónsdóttir, ${t.publish.schedule.ahead}`, 'Jóna Jónsdóttir']);
    expect(readSetAhead).toHaveBeenCalledTimes(1);
  });

  it('says the same of a publication, and of no other version', async () => {
    const readSetAhead = vi.fn(async () => new Set(['b']) as ReadonlySet<string>);
    await render({ readSetAhead });
    expect(rows().map(by)).toEqual([`Jóna Jónsdóttir birti, ${t.publish.schedule.ahead}`, 'Þú birtir']);
    expect(readSetAhead).toHaveBeenCalledTimes(1);
  });

  it('what the site shows is proven only by the site, and withdrawn once the entry is', async () => {
    await render({ request: requestRow('b', { ...NOT_CONFIRMED, live_retrying: true }) });
    await click(button('Opna útgáfuna frá 10. des. kl. 18:18'));
    expect(props().site).toBe('unproven');
    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ page: historyPage([withdrawal('c', '2026-12-24T10:00:00Z'), OLDER]), request: requestRow('c', { action: 'unpublish' }) });
    await click(button('Opna útgáfuna frá 10. des. kl. 18:18'));
    expect(props().site).toBe('withdrawn');
  });

  it('while a restore is on its way nothing leaves the comparison', async () => {
    await render();
    await click(button('Opna útgáfuna frá 10. des. kl. 18:18'));
    await act(async () => props().onBusyChange!(true));
    await act(async () => dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.querySelector('[data-testid="comparison"]')).not.toBeNull();
    await act(async () => props().onBusyChange!(false));
    await act(async () => dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.querySelector('[data-testid="comparison"]')).toBeNull();
  });
});

describe('„Sýna eldri“', () => {
  const next = { at: '2026-12-22T13:58:00.123456+00:00', id: 'b' };
  const first = historyPage([NEWER], { next });

  it('adds the next page by its cursor, asks for its names by the same one, focuses the first new row and says how many came', async () => {
    const { loadOlder, readPublishers } = await render({
      page: first,
      older: async () => historyPage([withdrawal('w', '2026-12-14T16:02:00Z', { actor: 'birkir' }), OLDER]),
      names: async (before) => (before ? { publishers: [{ id: 'birkir', name: 'Birkir Valsson', litljomi: false }], savedBy: null, draftVersion: null } : NAMES),
    });
    await click(button(h.older));
    expect(loadOlder).toHaveBeenCalledExactlyOnceWith(next);
    expect(readPublishers.mock.calls.map((c) => c[2])).toEqual([null, next]);
    expect(rows().map(by)).toEqual(['Jóna Jónsdóttir birti', 'Birkir Valsson', 'Þú birtir']);
    // A withdrawal has no button: its row takes the focus.
    expect(document.activeElement).toBe(rows()[1]);
    expect(dialog().querySelector('[role="status"]')!.textContent).toBe('2 línur bættust við');
    // The first publication has been reached.
    expect(button(h.older)).toBeUndefined();
  });

  it('a failed read keeps the button and says so; the next press adds the page', async () => {
    let fail = true;
    await render({
      page: first,
      older: async () => {
        if (fail) throw new Error('offline');
        return historyPage([OLDER]);
      },
    });
    await click(button(h.older));
    expect(dialog().querySelector('[role="alert"]')!.textContent).toBe(t.trash.failed);
    fail = false;
    await click(button(h.older));
    expect(dialog().querySelector('[role="alert"]')).toBeNull();
    expect(document.activeElement).toBe(button('Opna útgáfuna frá 10. des. kl. 18:18'));
  });

  it('one press at a time, the button staying where the focus is', async () => {
    const { loadOlder } = await render({ page: first, older: () => new Promise(() => undefined) });
    await click(button(h.older));
    await click(button(h.older));
    expect(loadOlder).toHaveBeenCalledOnce();
    expect(button(h.older)!.getAttribute('aria-disabled')).toBe('true');
    expect(button(h.older)!.disabled).toBe(false);
  });
});

describe('when a version was on the site (TM-09)', () => {
  it('stands on its row and over the version opened', async () => {
    const seen = (at: string) => ({ seen_at: at, seen_own: true, held: true });
    await render({ page: historyPage([{ ...NEWER, ...seen('2026-12-22T13:59:00Z') }, { ...OLDER, ...seen('2026-12-10T18:19:00Z') }]) });
    const line = 'Á vefnum frá 10. des. kl. 18:19 til 22. des. kl. 13:59';
    expect(rows().map((r) => r.querySelector('[data-testid="on-site"]')?.textContent)).toEqual(['Á vefnum frá 22. des. kl. 13:59', line]);
    await click(rows()[1]!.querySelector('button')!);
    expect(document.querySelector('[data-testid="version-on-site"]')!.textContent).toBe(line);
  });
});

describe('the drafts that something else replaced (WR-16)', () => {
  const kept = (id: string, reason: ReplacedDraft['reason'], over: Partial<ReplacedDraft> = {}): ReplacedDraft => ({ id, draft_version: 4, reason, saved_at: '2026-12-27T13:58:00Z', replaced_at: '2026-12-27T14:00:00Z', expires_at: '2027-01-03T14:00:00Z', ...over });
  const drafts = () => [...document.body.querySelectorAll<HTMLElement>('[data-testid="replaced-draft"]')];

  it('stand above the versions, with when, why and how long, also for an entry never published', async () => {
    await render({ page: historyPage([]), replaced: [kept('x', 'restore'), kept('y', 'conflict'), kept('z', 'take_back'), kept('w', 'other')] });
    const until = h.replaced.until.replace('{when}', '3. jan. 2027 kl. 14:00');
    expect(drafts().map((d) => d.textContent)).toEqual([h.replaced.byRestore, h.replaced.byConflict, h.replaced.byTakeBack, ''].map((by) => `Uppkastið frá 27. des. kl. 13:58${by}${until}`));
    expect(dialog().textContent).toContain(h.empty);
  });

  it('are not there once their time is over, nor when there are none', async () => {
    await render({ replaced: [kept('x', 'restore', { expires_at: '2026-12-28T12:00:00Z' })] });
    expect(dialog().textContent).not.toContain(h.replaced.title);
  });

  it('are read again each time the panel opens', async () => {
    const onReadReplaced = vi.fn();
    const { toggle } = await render({ onReadReplaced });
    expect(onReadReplaced).toHaveBeenCalledTimes(1);
    await toggle();
    await toggle();
    expect(onReadReplaced).toHaveBeenCalledTimes(2);
  });

  it('one opens in the panel, named by its time, and the way back leads to its row', async () => {
    await render({ replaced: [kept('x', 'conflict'), kept('y', 'restore')] });
    await click(drafts()[1]!.querySelector('button')!);
    expect(dialog().querySelector('h2')!.textContent).toBe('Uppkastið frá 27. des. kl. 13:58');
    expect(draftComparison.props).toMatchObject({ entryId: ENTRY, copy: { id: 'y' } });
    expect(document.querySelector('[data-testid="comparison"]')).toBeNull();
    await click(button(h.title));
    expect(document.querySelector('[data-testid="draft-comparison"]')).toBeNull();
    expect(document.activeElement).toBe(drafts()[1]!.querySelector('button'));
  });
});

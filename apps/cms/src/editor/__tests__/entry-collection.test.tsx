// @vitest-environment jsdom
// A type's entries in every view its module offers (decision 103.3), and the order of a manually
// ordered one (A12; spec §5.1): the order shown, the move buttons and the handle's arrow keys, each
// saved at once with its result in words, a failed move put back, one move at a time. Dragging is the
// browser specs' (e2e/manual-order.spec.ts, e2e/entry-views.spec.ts): jsdom has no layout to drop on.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const moveEntryAction = vi.hoisted(() => vi.fn());
vi.mock('@/app/(editor)/t/[tenant]/order-actions', () => ({ moveEntryAction }));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
// Each link's `prefetch`, by its address, so the tests see which links are not prefetched.
const prefetched = vi.hoisted(() => new Map<string, boolean | undefined>());
vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => {
    prefetched.set(href, prefetch);
    return <a href={href} {...rest}>{children}</a>;
  },
}));

const loadAssetPreview = vi.hoisted(() => vi.fn());
vi.mock('../media/preview-loader', () => ({ loadAssetPreview }));
/** api.type_order_publication's answers (stage 6), one per read, the last repeated, and the reads made. */
const orders = vi.hoisted(() => ({ answers: [] as unknown[][], reads: [] as unknown[] }));
vi.mock('@/lib/supabase/browser', () => ({
  createBrowserEditorClient: () => ({
    rpc: (_name: string, args: unknown) => ({
      select: async () => {
        orders.reads.push(args);
        return { data: orders.answers.length > 1 ? orders.answers.shift() : orders.answers[0], error: null };
      },
    }),
  }),
}));

const { EntryCollection } = await import('../EntryCollection');
type ListRow = import('../EntryCells').ListRow;
type EntryView = import('@litljomi/cms-schema').EntryView;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const id = (n: number) => `00000000-0000-4000-8000-0000000000e${n}`;
const row = (n: number, title: string | null, over: Partial<ListRow> = {}): ListRow => ({
  id: id(n),
  href: `/t/acme/partner/${id(n)}`,
  siteUrl: null,
  title,
  statusLabel: t.entries.statuses.published,
  tone: 'ok',
  updatedAt: '2026-11-12T12:00:00Z',
  updatedText: '12.11.2026, 12:00:00',
  ...over,
});
const ROWS = [row(1, 'Alfa'), row(2, 'Beta'), row(3, null)];
const o = t.entries.order;
const label = (s: string, title: string) => s.replace('{title}', title);

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  router.refresh.mockReset();
  moveEntryAction.mockReset();
  moveEntryAction.mockResolvedValue({ ok: true });
  loadAssetPreview.mockReset();
  loadAssetPreview.mockImplementation(async (_tenant: string, asset: string) => ({ ok: true, url: `https://x/${asset}.webp`, thumbnail: true, defaultAlt: null, focalX: null, focalY: null }));
  document.cookie = 'entry_view=; Path=/; Max-Age=0';
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const TABLE: readonly EntryView[] = ['table'];
type Shown = { views?: readonly EntryView[]; view?: EntryView; manual?: boolean; path?: string; follow?: { tenantId: string; type: string } | null; whole?: boolean };
const render = async (rows = ROWS, filtered = false, { views = TABLE, view = views[0]!, manual = true, path = '/', follow = null, whole = false }: Shown = {}) =>
  act(async () =>
    root.render(
      <EntryCollection rows={rows} views={views} view={view} path={path} tenantSlug="acme" manual={manual} filtered={filtered} fieldLabels={{}} detailLabel={null} dateLabel={null} icon="layers" toolbar={<i data-toolbar="" />} empty={<p>Tómt</p>} follow={follow} whole={whole} />,
    ),
  );
const titles = () => [...container.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('a')!.textContent);
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.getAttribute('aria-label') === name);
const statusText = () => container.querySelector('[role="status"]')!.textContent;
const click = async (el: HTMLElement) => act(async () => el.click());
const press = async (el: HTMLElement, key: string) =>
  act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));

describe('the manually ordered list as a table', () => {
  it('shows the rows in the order given, with an order column, a handle on every row and the buttons that can move it', async () => {
    await render();
    expect(titles()).toEqual(['Alfa', 'Beta', t.entries.untitled]);
    expect([...container.querySelectorAll('th')].map((th) => th.textContent)).toEqual([o.column, t.entries.title, t.entries.status, t.entries.updated]);
    expect(container.querySelectorAll('[data-handle]')).toHaveLength(3);
    expect(button(label(o.handle, 'Alfa'))).toBeDefined();
    expect(button(label(o.moveUp, 'Alfa'))).toBeUndefined();
    expect(button(label(o.moveDown, 'Alfa'))).toBeDefined();
    expect(button(label(o.moveUp, t.entries.untitled))).toBeDefined();
    expect(button(label(o.moveDown, t.entries.untitled))).toBeUndefined();
    expect(container.querySelector('a')!.getAttribute('href')).toBe(`/t/acme/partner/${id(1)}`);
    expect(container.querySelector('#entry-order-help')!.textContent).toBe(o.help);
    expect(container.querySelector('table')!.getAttribute('aria-describedby')).toBe('entry-order-help');
  });

  it('does not prefetch the entries its rows link to', async () => {
    prefetched.clear();
    await render();
    expect(prefetched.size).toBe(ROWS.length);
    expect([...prefetched.values()]).toEqual(ROWS.map(() => false));
  });

  it('says a filtered list moves only among the rows shown', async () => {
    await render(ROWS, true);
    expect(container.querySelector('#entry-order-help')!.textContent).toBe(`${o.help} ${o.filtered}`);
  });

  it('counts the places of the whole list where only its first entries are shown', async () => {
    await act(async () =>
      root.render(<EntryCollection rows={ROWS} views={TABLE} view="table" path="/t/acme/partner" tenantSlug="acme" manual filtered={false} total={340} fieldLabels={{}} detailLabel={null} dateLabel={null} icon="layers" toolbar={null} empty={null} />),
    );
    await click(button(label(o.moveDown, 'Alfa'))!);
    expect(statusText()).toBe('„Alfa“ er nú í sæti 2 af 340.');
  });

  it('moves down with a button: after the row below, saved at once, and says where it now is', async () => {
    await render();
    await click(button(label(o.moveDown, 'Alfa'))!);
    expect(moveEntryAction).toHaveBeenCalledWith(id(1), id(2), 'after');
    expect(titles()).toEqual(['Beta', 'Alfa', t.entries.untitled]);
    expect(statusText()).toBe(label(o.moved, 'Alfa').replace('{n}', '2').replace('{total}', '3'));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('moves up with the arrow key on the handle: before the row above, and focus stays on the moved row', async () => {
    await render();
    const handle = button(label(o.handle, t.entries.untitled))!;
    handle.focus();
    await press(handle, 'ArrowUp');
    expect(moveEntryAction).toHaveBeenCalledWith(id(3), id(2), 'before');
    expect(titles()).toEqual(['Alfa', t.entries.untitled, 'Beta']);
    expect(document.activeElement).toBe(button(label(o.handle, t.entries.untitled)));
    await press(button(label(o.handle, t.entries.untitled))!, 'ArrowUp');
    expect(moveEntryAction).toHaveBeenLastCalledWith(id(3), id(1), 'before');
    expect(titles()).toEqual([t.entries.untitled, 'Alfa', 'Beta']);
    // At the top, ArrowUp asks for nothing.
    await press(button(label(o.handle, t.entries.untitled))!, 'ArrowUp');
    expect(moveEntryAction).toHaveBeenCalledTimes(2);
  });

  it('shows the move while it is saved and ignores another until it is done', async () => {
    let answer: (v: { ok: boolean }) => void = () => {};
    moveEntryAction.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await render();
    await click(button(label(o.moveDown, 'Alfa'))!);
    expect(titles()).toEqual(['Beta', 'Alfa', t.entries.untitled]);
    expect(statusText()).toBe(o.saving);
    await click(button(label(o.moveDown, 'Beta'))!);
    expect(moveEntryAction).toHaveBeenCalledTimes(1);
    await act(async () => answer({ ok: true }));
    expect(statusText()).toBe(label(o.moved, 'Alfa').replace('{n}', '2').replace('{total}', '3'));
  });

  it('puts the list back and says so in plain words when a move fails or throws', async () => {
    moveEntryAction.mockResolvedValueOnce({ ok: false, code: 'error' });
    await render();
    await click(button(label(o.moveDown, 'Alfa'))!);
    expect(titles()).toEqual(['Alfa', 'Beta', t.entries.untitled]);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(o.failed);
    expect(statusText()).toBe('');
    expect(document.activeElement).toBe(button(label(o.handle, 'Alfa')));

    moveEntryAction.mockRejectedValueOnce(new Error('network'));
    await click(button(label(o.moveUp, 'Beta'))!);
    expect(titles()).toEqual(['Alfa', 'Beta', t.entries.untitled]);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(o.failed);

    // The next move that works clears the error.
    await click(button(label(o.moveUp, 'Beta'))!);
    expect(titles()).toEqual(['Beta', 'Alfa', t.entries.untitled]);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('keeps a move over a list that was read before it, and reads the list once more when it is saved', async () => {
    let answer = (_: unknown) => {};
    moveEntryAction.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await render();
    await click(button(label(o.moveDown, 'Alfa'))!);
    // A kept page, being read again, answers with the order as it was, and with a title changed since.
    await render([row(1, 'Alfa'), row(2, 'Beta ný'), row(3, null)]);
    expect(titles()).toEqual(['Beta ný', 'Alfa', t.entries.untitled]);
    // So does a second one that comes while the move is being saved.
    await render([row(1, 'Alfa'), row(2, 'Beta ný'), row(3, null)]);
    expect(titles()).toEqual(['Beta ný', 'Alfa', t.entries.untitled]);
    expect(router.refresh).not.toHaveBeenCalled();
    await act(async () => answer({ ok: true }));
    expect(titles()).toEqual(['Beta ný', 'Alfa', t.entries.untitled]);
    expect(router.refresh).toHaveBeenCalledOnce();
    // What was read after the move is shown as it is.
    await render([row(3, null), row(2, 'Beta ný'), row(1, 'Alfa')]);
    expect(titles()).toEqual([t.entries.untitled, 'Beta ný', 'Alfa']);
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it('takes a new list from the server in place of the one shown', async () => {
    await render();
    await click(button(label(o.moveDown, 'Alfa'))!);
    await render([row(4, 'Delta'), row(1, 'Alfa')]);
    expect(titles()).toEqual(['Delta', 'Alfa']);
  });
});

const BOTH: readonly EntryView[] = ['table', 'grid'];
const cards = () => [...container.querySelectorAll('.tiles > li')].map((li) => li.querySelector('.tile-name')!.textContent);
const viewButton = (name: string) => button(name)!;

describe('the views of a list', () => {
  it('changes the view at once, remembers it for the list, and asks for nothing', async () => {
    const pictured = [row(1, 'Alfa', { media: 'a1' }), row(2, 'Beta', { media: null })];
    await render(pictured, false, { views: BOTH, manual: false });
    expect(container.querySelector('table')).not.toBeNull();
    expect(viewButton(t.library.view.list).getAttribute('aria-pressed')).toBe('true');
    expect(loadAssetPreview).toHaveBeenCalledExactlyOnceWith('acme', 'a1');

    await click(viewButton(t.library.view.grid));
    expect(container.querySelector('table')).toBeNull();
    expect(cards()).toEqual(['Alfa', 'Beta']);
    expect(viewButton(t.library.view.grid).getAttribute('aria-pressed')).toBe('true');
    expect(document.cookie).toBe('entry_view=grid');
    // The same picture, already there; none for the entry without one, which shows its type's icon.
    expect(loadAssetPreview).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('.tiles img')).toHaveLength(1);
    expect(container.querySelectorAll('.tile-pic > svg')).toHaveLength(1);
    // What both views share stays.
    expect(container.querySelector('[data-toolbar]')).not.toBeNull();
  });

  it('shows each picture whole where the module says so, and cut by its focal point elsewhere', async () => {
    loadAssetPreview.mockImplementation(async (_tenant: string, asset: string) => ({ ok: true, url: `https://x/${asset}.webp`, thumbnail: true, defaultAlt: null, focalX: 0.2, focalY: 0.8 }));
    const pictured = [row(1, 'Alfa', { media: 'a1' }), row(2, 'Beta', { media: null })];
    const boxes = () => [...container.querySelectorAll('.tile-pic')].map((box) => [box.classList.contains('tile-whole'), box.querySelector('img')?.style.objectPosition]);
    await render(pictured, false, { views: ['cards'], whole: true });
    // A card without a picture keeps its initials on the quiet ground.
    expect(boxes()).toEqual([[true, ''], [false, undefined]]);
    await render(pictured, false, { views: ['cards'] });
    expect(boxes()).toEqual([[false, '20% 80%'], [false, undefined]]);
  });

  it('shows the remembered view on a page that was drawn before the choice', async () => {
    document.cookie = 'entry_view=grid; Path=/';
    await render(ROWS, false, { views: BOTH, view: 'table' });
    expect(cards()).toHaveLength(3);
  });

  it('keeps the choice through the page’s own refreshes where the browser keeps no cookie', async () => {
    const kept = vi.spyOn(document, 'cookie', 'set').mockImplementation(() => undefined);
    await render(ROWS, false, { views: ['table', 'grid'] });
    await click(viewButton(t.library.view.grid));
    await render([...ROWS], false, { views: ['table', 'grid'] });
    expect(cards()).toHaveLength(3);
    kept.mockRestore();
  });

  it('opens each entry from its whole card, without reading any ahead', async () => {
    prefetched.clear();
    await render(ROWS, false, { views: ['grid'], manual: false });
    expect([...container.querySelectorAll('.tiles > li > a')].map((a) => a.getAttribute('href'))).toEqual(ROWS.map((r) => r.href));
    expect([...prefetched.values()]).toEqual(ROWS.map(() => false));
    expect(button(t.library.view.list)).toBeUndefined();
  });

  it('says a status on an image card only when there is something to do, and to a screen reader always', async () => {
    const rows = [row(1, 'Alfa'), row(2, 'Beta', { tone: 'warning', statusLabel: t.entries.statuses.changed })];
    await render(rows, false, { views: ['grid'], manual: false });
    const said = [...container.querySelectorAll('.tiles > li')].map((li) => ({ pill: li.querySelector('.pill')?.textContent, text: li.querySelector('.sr-only')?.textContent }));
    expect(said).toEqual([
      { pill: undefined, text: t.entries.statuses.published },
      { pill: t.entries.statuses.changed, text: undefined },
    ]);
  });

  it('shows a person without a picture by the initials, with the status and the time', async () => {
    await render([row(1, 'Anna Björk Jónsdóttir', { detail: 'Lögmaður' })], false, { views: ['cards'] });
    const card = container.querySelector('.tiles-cards > li')!;
    expect(card.querySelector('.tile-ini')!.textContent).toBe('AJ');
    expect(card.textContent).toContain('Lögmaður');
    expect(card.querySelector('.pill')!.textContent).toBe(t.entries.statuses.published);
    expect(card.querySelector('time')!.getAttribute('datetime')).toBe('2026-11-12T12:00:00Z');
  });

  it('shows what stands in place of the rows when there are none, without a switch', async () => {
    await render([], false, { views: BOTH });
    expect(container.textContent).toBe('Tómt');
    expect(button(t.library.view.grid)).toBeUndefined();
  });
});

describe.each<EntryView>(['grid', 'cards'])('the manually ordered list as %s', (view) => {
  const shown: Shown = { views: [view] };

  it('has a handle and a button each way on every card, always, and says how the order is changed', async () => {
    await render(ROWS, true, shown);
    expect(container.querySelectorAll('[data-handle]')).toHaveLength(3);
    expect(button(label(o.moveForward, 'Alfa'))!.disabled).toBe(true);
    expect(button(label(o.moveBack, 'Alfa'))!.disabled).toBe(false);
    expect(button(label(o.moveBack, t.entries.untitled))!.disabled).toBe(true);
    expect(container.querySelector('#entry-order-help')!.textContent).toBe(`${o.help} ${o.filtered}`);
    expect(container.querySelector('ol')!.getAttribute('aria-describedby')).toBe('entry-order-help');
  });

  it('moves with the buttons and the handle’s arrows as the table does, with the focus on the moved card', async () => {
    await render(ROWS, false, shown);
    await click(button(label(o.moveBack, 'Alfa'))!);
    expect(moveEntryAction).toHaveBeenLastCalledWith(id(1), id(2), 'after');
    expect(cards()).toEqual(['Beta', 'Alfa', t.entries.untitled]);
    expect(statusText()).toBe(label(o.moved, 'Alfa').replace('{n}', '2').replace('{total}', '3'));
    const handle = [...container.querySelectorAll<HTMLElement>('[data-handle]')][1]!;
    expect(document.activeElement).toBe(handle);
    await press(handle, 'ArrowLeft');
    expect(moveEntryAction).toHaveBeenLastCalledWith(id(1), id(2), 'before');
    expect(cards()).toEqual(['Alfa', 'Beta', t.entries.untitled]);
  });

  it('puts the cards back and says so when a move fails', async () => {
    moveEntryAction.mockResolvedValueOnce({ ok: false, code: 'error' });
    await render(ROWS, false, shown);
    await click(button(label(o.moveBack, 'Alfa'))!);
    expect(cards()).toEqual(['Alfa', 'Beta', t.entries.untitled]);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(o.failed);
    expect(document.activeElement).toBe(container.querySelector('[data-handle]'));
  });
});

// NV-01: „Færa efst“ and „Færa í sæti…“, from a menu on every row or card of the whole list.
describe.each<[EntryView, string]>([
  ['table', o.toTop],
  ['grid', o.toFront],
  ['cards', o.toFront],
])('the jumps of a manually ordered list as %s', (view, toTop) => {
  const shown: Shown = { views: [view] };
  const order = () => [...container.querySelectorAll('[data-entry-row]')].map((el) => el.getAttribute('data-entry-row'));
  const more = (title: string) => button(label(o.more, title));
  /** Opens a row's menu with the keyboard, as Radix listens for it, and gives its items. */
  const menuOf = async (title: string) => {
    const trigger = more(title)!;
    await act(async () => {
      trigger.focus();
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  };
  const choose = async (title: string, item: string) => click((await menuOf(title)).find((m) => m.textContent === item)!);
  const dialog = () => document.querySelector<HTMLDialogElement>('[data-testid="order-place-dialog"]');
  const field = () => dialog()!.querySelector<HTMLInputElement>('input')!;
  const type = async (text: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(field(), text);
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const submit = async () => click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === o.placeMove || b.textContent === o.placeMoving)!);
  const FIVE = [row(1, 'Alfa'), row(2, 'Beta'), row(3, 'Gamma'), row(4, 'Delta'), row(5, null)];

  it('offers the menu on every row of the whole list, and never under a search or a status, or for one entry', async () => {
    await render(ROWS, false, shown);
    expect(container.querySelectorAll('[data-order-more]')).toHaveLength(3);
    expect(more('Alfa')).toBeDefined();
    expect(more(t.entries.untitled)).toBeDefined();
    expect((await menuOf('Beta')).map((m) => m.textContent)).toEqual([toTop, o.toPlace]);
    await render(ROWS, true, shown);
    expect(container.querySelectorAll('[data-order-more]')).toHaveLength(0);
    // The step moves stay, relative to the rows shown.
    expect(container.querySelectorAll('[data-handle]')).toHaveLength(3);
    await render([row(1, 'Alfa')], false, shown);
    expect(container.querySelectorAll('[data-order-more]')).toHaveLength(0);
    await render(ROWS, false, { ...shown, manual: false });
    expect(container.querySelectorAll('[data-order-more]')).toHaveLength(0);
  });

  it('moves an entry to the top in one move, says where it is, and marks its row', async () => {
    await render(FIVE, false, shown);
    await choose('Delta', toTop);
    expect(moveEntryAction).toHaveBeenCalledExactlyOnceWith(id(4), id(1), 'before');
    expect(order()).toEqual([id(4), id(1), id(2), id(3), id(5)]);
    expect(statusText()).toBe(label(o.moved, 'Delta').replace('{n}', '1').replace('{total}', '5'));
    expect(container.querySelector(`[data-entry-row="${id(4)}"]`)!.hasAttribute('data-return')).toBe(true);
    expect(container.querySelectorAll('[data-return]')).toHaveLength(1);
  });

  it('does not offer the top to the entry already there', async () => {
    await render(ROWS, false, shown);
    const top = (await menuOf('Alfa')).find((m) => m.textContent === toTop)!;
    expect(top.hasAttribute('data-disabled')).toBe(true);
    await click(top);
    expect(moveEntryAction).not.toHaveBeenCalled();
  });

  it('asks for the place in a dialog that names the entry and says where it stands', async () => {
    await render(FIVE, false, shown);
    await choose('Delta', o.toPlace);
    expect(dialog()).not.toBeNull();
    const [titleId, subId] = dialog()!.getAttribute('aria-labelledby')!.split(' ');
    expect(document.getElementById(titleId!)!.textContent).toBe(o.placeTitle);
    expect(document.getElementById(subId!)!.textContent).toBe('„Delta“');
    expect(dialog()!.querySelector('label')!.textContent).toBe(o.placeLabel);
    expect(dialog()!.textContent).toContain(o.placeHelp.replace('{total}', '5').replace('{n}', '4'));
    // The field is the one the dialog gives the focus as it opens (ui/Dialog). That it holds it is the
    // browser spec's to see: jsdom has no modal dialog, so the closing menu's focus trap still pulls.
    expect(dialog()!.querySelector('[data-autofocus]')).toBe(field());
    expect(field().getAttribute('inputmode')).toBe('numeric');
  });

  it('refuses a place outside the list, anything that is no whole number, and the place it has, and asks for nothing', async () => {
    await render(FIVE, false, shown);
    await choose('Delta', o.toPlace);
    const alert = () => dialog()!.querySelector('[role="alert"]')?.textContent;
    for (const wrong of ['', '0', '6', '2,5', 'tvö', '-1']) {
      await type(wrong);
      await submit();
      expect(alert()).toBe(o.placeInvalid.replace('{total}', '5'));
      expect(field().getAttribute('aria-invalid')).toBe('true');
    }
    await type('4');
    // Typing takes the message away until the next attempt.
    expect(alert()).toBeUndefined();
    await submit();
    expect(alert()).toBe(o.placeSame.replace('{n}', '4'));
    expect(moveEntryAction).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  it('moves the entry to the place typed in one move, relative to the entry that stands there, and says where it went', async () => {
    await render(FIVE, false, shown);
    await choose('Delta', o.toPlace);
    await type('2');
    await submit();
    // Towards the first: before the entry now at place 2.
    expect(moveEntryAction).toHaveBeenCalledExactlyOnceWith(id(4), id(2), 'before');
    expect(order()).toEqual([id(1), id(4), id(2), id(3), id(5)]);
    expect(dialog()).toBeNull();
    expect(statusText()).toBe(label(o.moved, 'Delta').replace('{n}', '2').replace('{total}', '5'));
    expect(container.querySelector(`[data-entry-row="${id(4)}"]`)!.hasAttribute('data-return')).toBe(true);
    // The focus comes back to the entry's menu, in its new place.
    expect(document.activeElement).toBe(more('Delta'));

    // Towards the last: after the entry now at that place.
    moveEntryAction.mockClear();
    await choose('Alfa', o.toPlace);
    await type(' 5 ');
    await act(async () => void field().form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(moveEntryAction).toHaveBeenCalledExactlyOnceWith(id(1), id(5), 'after');
    expect(order()).toEqual([id(4), id(2), id(3), id(5), id(1)]);
    expect(statusText()).toBe(label(o.moved, 'Alfa').replace('{n}', '5').replace('{total}', '5'));
  });

  it('stays open and locked while the move is saved, and says a failure inside, with the list put back', async () => {
    let answer: (v: { ok: boolean }) => void = () => {};
    moveEntryAction.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await render(FIVE, false, shown);
    await choose('Delta', o.toPlace);
    await type('1');
    await submit();
    const buttons = () => [...dialog()!.querySelectorAll<HTMLButtonElement>('.dlg-acts button')];
    expect(buttons().map((b) => [b.textContent, b.disabled])).toEqual([
      [t.trash.cancel, true],
      [o.placeMoving, true],
    ]);
    expect(dialog()!.querySelector<HTMLButtonElement>(`[aria-label="${t.app.helpDialog.close}"]`)!.disabled).toBe(true);
    expect(order()[0]).toBe(id(4));
    await act(async () => answer({ ok: false }));
    expect(dialog()).not.toBeNull();
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe(o.failed);
    expect(order()).toEqual(FIVE.map((r) => r.id));
    expect(container.querySelector('[data-return]')).toBeNull();
    expect(buttons().map((b) => b.disabled)).toEqual([false, false]);
    // Again, and it goes through.
    await submit();
    expect(moveEntryAction).toHaveBeenCalledTimes(2);
    expect(dialog()).toBeNull();
    expect(order()[0]).toBe(id(4));
  });

  it('changes nothing when the dialog is left', async () => {
    await render(FIVE, false, shown);
    await choose('Delta', o.toPlace);
    await type('1');
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === t.trash.cancel)!);
    expect(dialog()).toBeNull();
    expect(moveEntryAction).not.toHaveBeenCalled();
    expect(order()).toEqual(FIVE.map((r) => r.id));
  });
});

it('keeps a moved entry’s place, and a move still being saved, when the view changes', async () => {
  let answer: (v: { ok: boolean }) => void = () => {};
  moveEntryAction.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  await render(ROWS, false, { views: BOTH });
  await click(button(label(o.moveDown, 'Alfa'))!);
  await click(viewButton(t.library.view.grid));
  expect(cards()).toEqual(['Beta', 'Alfa', t.entries.untitled]);
  expect(statusText()).toBe(o.saving);
  await click(button(label(o.moveBack, 'Beta'))!);
  expect(moveEntryAction).toHaveBeenCalledTimes(1);
  await act(async () => answer({ ok: false }));
  expect(cards()).toEqual(['Alfa', 'Beta', t.entries.untitled]);
  await click(viewButton(t.library.view.list));
  expect(titles()).toEqual(['Alfa', 'Beta', t.entries.untitled]);
});

describe('stage 6: the new order followed to the site', () => {
  const FOLLOW = { tenantId: '00000000-0000-4000-8000-0000000000f1', type: 'partner' };
  const order = (state: string | null, version = 4) => [
    { type: 'partner', version, tracked: true, state, changed_at: '2026-12-28T09:40:00Z', read_at: state === null ? '2026-12-28T09:41:00Z' : null, confirmed_at: state === null ? '2026-12-28T09:41:30Z' : null },
  ];
  const later = async (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  beforeEach(() => {
    vi.useFakeTimers();
    orders.answers = [];
    orders.reads = [];
  });
  afterEach(() => vi.useRealTimers());

  it('after a published entry\'s move: on its way, then „Nýja röðin er komin á vefinn.“ only once read so', async () => {
    orders.answers = [order('pending'), order(null)];
    await render(ROWS.map((r) => ({ ...r, published: true })), false, { follow: FOLLOW });
    await click(button(label(o.moveDown, 'Alfa'))!);
    expect(statusText()).toBe(`${label(o.moved, 'Alfa').replace('{n}', '2').replace('{total}', '3')}·${t.library.publication.onTheWay}`);
    // The first read waits 2.5 s, as the publish panel's does.
    await later(2_600);
    expect(orders.reads).toEqual([{ p_tenant_id: FOLLOW.tenantId, p_type: 'partner' }]);
    expect(statusText()).toContain(t.library.publication.onTheWay);
    await later(600);
    expect(statusText()).toBe(o.arrived);
    const reads = orders.reads.length;
    await later(60_000);
    expect(orders.reads.length).toBe(reads);
  });

  it('says it has not been seen, without „Kerfið reynir aftur“ once nothing tries again; never arrived without a confirmation', async () => {
    orders.answers = [order('unconfirmed')];
    await render(ROWS.map((r) => ({ ...r, published: true })), false, { follow: FOLLOW });
    await click(button(label(o.moveDown, 'Alfa'))!);
    await later(2_600);
    expect(statusText()).toBe(o.notSeenFinal);

    // No state but no confirmation (the move no longer counts as recent): the step last seen stays.
    orders.answers = [order('problem'), [{ ...order(null)[0]!, read_at: null, confirmed_at: null }]];
    await click(button(label(o.moveUp, 'Alfa'))!);
    await later(2_600);
    expect(statusText()).toBe(o.notSeen);
    await later(30_000);
    expect(statusText()).toBe(o.notSeen);
  });

  it('says it has not been seen for a problem; and a draft\'s move, or a list not followed, keeps the line as before', async () => {
    orders.answers = [order('problem')];
    await render(ROWS.map((r) => ({ ...r, published: true })), false, { follow: FOLLOW });
    await click(button(label(o.moveDown, 'Alfa'))!);
    await later(3_000);
    expect(statusText()).toBe(o.notSeen);

    orders.reads = [];
    await render(ROWS.map((r) => ({ ...r, published: false })), false, { follow: FOLLOW });
    await click(button(label(o.moveDown, 'Beta'))!);
    await later(5_000);
    expect(statusText()).not.toContain(t.library.publication.onTheWay);
    expect(orders.reads).toEqual([]);

    await render(ROWS.map((r) => ({ ...r, published: true })), false, { follow: null });
    await click(button(label(o.moveUp, 'Beta'))!);
    await later(5_000);
    expect(statusText()).not.toContain(t.library.publication.onTheWay);
    expect(orders.reads).toEqual([]);
  });
});

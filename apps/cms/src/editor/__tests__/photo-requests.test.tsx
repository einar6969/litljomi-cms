// @vitest-environment jsdom
// The photo request in the library (MD-10; decision 120): the dialog that makes one, the list, and the tray with each answer's
// words. (jsdom draws no picture and has no modal dialogs: focus and the pictures are e2e/photo-request.spec.ts's.)
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { PhotoRequest, WaitingPhoto } from '../photo-requests';
import { TrayAddresses, type TrayView } from '../media/requests/tray-addresses';
import { asksFor, differsFrom, failureWords } from '../media/requests/words';

const actions = vi.hoisted(() => ({ openPhotoRequestAction: vi.fn(), closePhotoRequestAction: vi.fn(), photoAddressesAction: vi.fn(), takePhotoAction: vi.fn(), declinePhotoAction: vi.fn() }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/app/(editor)/t/[tenant]/photo-actions', () => actions);
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
const { AskForPhotos } = await import('../media/requests/AskForPhotos');
const { PhotoRequests } = await import('../media/requests/PhotoRequests');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const p = t.photoRequests;
const NOW = Date.parse('2026-12-31T12:00:00Z');
const REQUEST: PhotoRequest = { id: 'r1', asked: 'Þrjár <b>myndir</b>', shape: 'landscape', min_width: 1600, min_height: null, made_on: '2026-12-31', last_day: '2027-01-14', open: true, waiting: 2, places_left: 38, deleted_on: '2027-02-14' };
const photo = (id: string, over: Partial<WaitingPhoto> = {}): WaitingPhoto => ({ id, request_id: 'r1', file_name: `${id}.jpg`, sender_name: 'Jóna <i>J</i>', mime: 'image/jpeg', bytes: 10, width: 10, height: 10, waiting_since: '2026-12-31T10:00:00Z', being_taken: false, ...over });
const who = { tenantSlug: 'demo', userId: 'u' };

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  for (const mock of [refresh, ...Object.values(actions)]) mock.mockReset();
  actions.photoAddressesAction.mockImplementation(async ({ placeIds }: { placeIds: string[] }) => ({ ok: true, urls: Object.fromEntries(placeIds.map((id) => [id, `https://storage.example/${id}?n=${actions.photoAddressesAction.mock.calls.length}`])) }));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});
const all = <T extends Element = HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
const dialog = () => document.querySelector('dialog');
const button = (words: string, within: ParentNode = document) => [...within.querySelectorAll('button')].find((b) => b.textContent === words);
const labelled = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const press = (el: HTMLElement | null | undefined) =>
  act(async () => {
    el!.click();
    await vi.advanceTimersByTimeAsync(400);
  });
const type = (label: string, value: string) =>
  act(async () => {
    const el = [...dialog()!.querySelectorAll('label')].find((l) => l.textContent!.startsWith(label))!.querySelector<HTMLInputElement>('input, textarea, select')!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });

describe('„Biðja um myndir“', () => {
  const open = async () => {
    await act(async () => root.render(<AskForPhotos {...who} />));
    await press(button(p.ask));
  };
  const make = () => press(button(p.make));

  it('asks with a last day two weeks ahead, and nothing of shape or size, unless the editor says', async () => {
    actions.openPhotoRequestAction.mockResolvedValue({ ok: true, id: 'r1', key: 'k'.repeat(43), requests: [] });
    await open();
    const day = dialog()!.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect([day.value, day.min, day.max]).toEqual(['2027-01-14', '2026-12-31', '2027-01-29']);
    await type(p.asked, '  Myndir af húsinu ');
    await make();
    expect(actions.openPhotoRequestAction).toHaveBeenCalledWith({ tenant: 'demo', userId: 'u', asked: 'Myndir af húsinu', lastDay: '2027-01-14', shape: null, minWidth: null, minHeight: null });
  });

  it('shows the link once, says so, and reads the page again only when it is closed', async () => {
    actions.openPhotoRequestAction.mockResolvedValue({ ok: true, id: 'r1', key: 'k'.repeat(43), requests: [] });
    await open();
    await type(p.asked, 'Myndir');
    await type(p.shape, 'portrait');
    await type(p.width, '1600');
    await make();
    expect(actions.openPhotoRequestAction.mock.lastCall![0]).toMatchObject({ shape: 'portrait', minWidth: 1600, minHeight: null });
    expect(dialog()!.querySelector<HTMLInputElement>('input')!.value).toBe(`${window.location.origin}/photo-request#${'k'.repeat(43)}`);
    expect(dialog()!.textContent).toContain(p.once);
    expect(refresh).not.toHaveBeenCalled();
    await press(button(p.done));
    expect(dialog()).toBeNull();
    expect(refresh).toHaveBeenCalledOnce();
    // Opened again, it is a new one.
    await press(button(p.ask));
    expect(dialog()!.textContent).toContain(p.intro);
  });

  it.each<[string, () => Promise<void>, string]>([
    ['nothing asked for', () => type(p.asked, '  '), p.errors.asked],
    ['a day gone by', () => type(p.lastDay, '2026-12-30'), 'Veldu dag frá deginum í dag til 29. janúar 2027.'],
    ['a day too far ahead', () => type(p.lastDay, '2027-01-30'), 'Veldu dag frá deginum í dag til 29. janúar 2027.'],
    ['no day', () => type(p.lastDay, ''), 'Veldu dag frá deginum í dag til 29. janúar 2027.'],
    ['a size that is none', () => type(p.width, '12a'), p.errors.side],
    ['a size too large', () => type(p.height, '20001'), p.errors.side],
  ])('sends nothing with %s, and says what to do', async (_name, wrong, words) => {
    await open();
    await type(p.asked, 'Myndir');
    await wrong();
    await make();
    expect(actions.openPhotoRequestAction).not.toHaveBeenCalled();
    expect(all('dialog .err').map((el) => el.textContent)).toEqual([words]);
  });

  it.each([
    ['too_many', p.errors.too_many],
    ['last_day', 'Veldu dag frá deginum í dag til 29. janúar 2027.'],
    ['off', p.errors.off],
    ['auth', p.errors.auth],
    ['invalid', p.errors.error],
    ['error', p.errors.error],
  ])('keeps what was typed when it is refused (%s)', async (code, words) => {
    actions.openPhotoRequestAction.mockResolvedValue({ ok: false, code });
    await open();
    await type(p.asked, 'Myndir');
    await make();
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe(words);
    expect(dialog()!.querySelector('textarea')!.value).toBe('Myndir');
  });
});

const showList = async (request: Partial<PhotoRequest> = {}, photos: WaitingPhoto[] | null = [photo('a'), photo('b')]) => {
  await act(async () => root.render(<PhotoRequests {...who} now={new Date(NOW).toISOString()} listed={[{ request: { ...REQUEST, ...request }, photos }]} />));
  await act(async () => vi.advanceTimersByTimeAsync(50));
};
const card = () => document.querySelector('[data-testid="photo-request"]')!;
const cards = () => all('[data-testid="waiting-photo"]');

describe('„Myndabeiðnir“', () => {
  it('says what was asked, until when, and how many wait', async () => {
    await showList();
    expect(card().querySelector('h2')!.textContent).toBe(REQUEST.asked);
    for (const words of ['Opin til 14. janúar', 'Á breiddina', 'Minnst 1600 px á breidd', '2 myndir til yfirferðar']) expect(card().textContent).toContain(words);
    expect(card().textContent).not.toContain('eyðast');
  });

  it('says of one that is over that it is closed, and when what waits is deleted', async () => {
    await showList({ open: false, deleted_on: '2027-01-30' });
    expect(card().textContent).toContain(p.closed);
    expect(card().textContent).toContain('Myndir sem bíða eyðast 30. janúar');
    expect(button(p.close)).toBeUndefined();
    // Not of nothing: once the last has left, there is nothing to delete.
    actions.takePhotoAction.mockResolvedValue({ ok: true, assetId: 'a', defaultAlt: null });
    await press(labelled(`${p.take}: a.jpg`));
    expect(card().textContent).toContain('Myndir sem bíða eyðast');
    await press(labelled(`${p.take}: b.jpg`));
    expect(card().textContent).toContain(p.none);
    expect(card().textContent).not.toContain('Myndir sem bíða eyðast');
  });

  it('gives the page\'s heading the focus when the closed request leaves the list', async () => {
    actions.closePhotoRequestAction.mockResolvedValue({ ok: true, requests: [] });
    const page = (listed: Parameters<typeof PhotoRequests>[0]['listed']) => act(async () => root.render(<main><h1>{p.title}</h1><PhotoRequests {...who} now={new Date(NOW).toISOString()} listed={listed} /></main>));
    await page([{ request: { ...REQUEST, waiting: 0 }, photos: [] }]);
    await press(button(p.close));
    await press(button(p.close, dialog()!));
    expect(document.activeElement).toBe(card().querySelector('h2'));
    await page([]);
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });

  it('says so when the photos could not be read, never that none wait', async () => {
    await showList({}, null);
    expect(card().textContent).toContain(p.notShownAll);
    expect(card().textContent).not.toContain(p.none);
  });

  it('closes one after a question, and says a failure inside it', async () => {
    actions.closePhotoRequestAction.mockResolvedValueOnce({ ok: false, code: 'error' }).mockResolvedValue({ ok: true, requests: null });
    await showList();
    await press(button(p.close));
    expect(dialog()!.textContent).toContain(p.closeQuestion);
    expect(document.activeElement).toBe(button(t.publish.cancel));
    await press(button(p.close, dialog()!));
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe(p.errors.error);
    await press(button(p.close, dialog()!));
    expect(actions.closePhotoRequestAction).toHaveBeenLastCalledWith({ tenant: 'demo', userId: 'u', requestId: 'r1' });
    expect(dialog()).toBeNull();
    expect(card().textContent).toContain(p.closed);
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('the tray', () => {
  const drawn = (i: number, width: number, height: number) =>
    act(async () => {
      const img = cards()[i]!.querySelector('img')!;
      Object.defineProperties(img, { naturalWidth: { value: width }, naturalHeight: { value: height } });
      img.dispatchEvent(new Event('load'));
    });

  it('asks for the addresses together, and says who sent each and how large the browser found it', async () => {
    await showList();
    expect(actions.photoAddressesAction.mock.calls).toEqual([[{ tenant: 'demo', userId: 'u', placeIds: ['a', 'b'] }]]);
    expect(cards()[0]!.querySelector('img')!.getAttribute('src')).toBe('https://storage.example/a?n=1');
    expect(cards()[0]!.textContent).toContain('Frá: Jóna <i>J</i>');
    await drawn(0, 4032, 3024);
    expect(cards()[0]!.textContent).toContain('4032 × 3024 px');
    expect(cards()[0]!.querySelector('.fnote')).toBeNull();
    await drawn(1, 900, 1200);
    expect([...cards()[1]!.querySelectorAll('.fnote')].map((el) => el.textContent)).toEqual([p.smaller, p.otherShape]);
  });

  it('gets another address when one has run out, and says so when that is no better', async () => {
    await showList();
    const fail = () =>
      act(async () => {
        cards()[0]!.querySelector('img')!.dispatchEvent(new Event('error'));
        await vi.advanceTimersByTimeAsync(50);
      });
    await fail();
    expect(cards()[0]!.querySelector('img')!.getAttribute('src')).toBe('https://storage.example/a?n=2');
    await fail();
    expect(cards()[0]!.textContent).toContain(p.notShown);
    expect(actions.photoAddressesAction).toHaveBeenCalledTimes(2);
    button(p.retry)!.focus();
    await press(button(p.retry));
    expect(document.activeElement).toBe(cards()[0]);
    expect(cards()[0]!.querySelector('img')!.getAttribute('src')).toBe('https://storage.example/a?n=3');
  });

  it('tries again also where the new address is the same text, and says so when it fails', async () => {
    actions.photoAddressesAction.mockImplementation(async ({ placeIds }: { placeIds: string[] }) => ({ ok: true, urls: Object.fromEntries(placeIds.map((id) => [id, `https://storage.example/${id}`])) }));
    await showList();
    const image = () => cards()[0]!.querySelector('img');
    const fail = () =>
      act(async () => {
        image()!.dispatchEvent(new Event('error'));
        await vi.advanceTimersByTimeAsync(50);
      });
    const first = image();
    await fail();
    expect(image()).not.toBeNull();
    expect(image()).not.toBe(first);
    await fail();
    expect(cards()[0]!.textContent).toContain(p.notShown);
  });

  it('says when no address was given, and asks again on request', async () => {
    actions.photoAddressesAction.mockResolvedValueOnce({ ok: false, code: 'error' });
    await showList();
    expect(card().querySelector('[role="alert"]')!.textContent).toContain(p.notShownAll);
    button(p.retry)!.focus();
    await press(button(p.retry));
    expect(card().querySelector('[role="alert"]')).toBeNull();
    expect(document.activeElement).toBe(card().querySelector('[data-testid="tray-count"]'));
    expect(cards()[1]!.querySelector('img')).not.toBeNull();
  });

  it('„Taka í safn“ acts at once: the photo leaves, with the way to its file', async () => {
    actions.takePhotoAction.mockResolvedValue({ ok: true, assetId: 'a', defaultAlt: null });
    await showList();
    await press(labelled(`${p.take}: a.jpg`));
    expect(actions.takePhotoAction).toHaveBeenCalledWith({ tenant: 'demo', userId: 'u', placeId: 'a' });
    expect(cards()).toHaveLength(1);
    expect(card().querySelector('[data-testid="tray-count"]')!.textContent).toBe('1 mynd til yfirferðar');
    expect(card().querySelector('[role="status"]')!.textContent).toContain('Komin í safnið: a.jpg');
    expect(card().querySelector('[role="status"] a')!.getAttribute('href')).toBe('/t/demo/assets?file=a');
  });

  it.each([
    ['busy', p.errors.busy],
    ['unusable', p.errors.unusable],
    ['off', p.errors.off],
    ['auth', p.errors.auth],
    ['error', p.errors.error],
    ['invalid', p.errors.error],
  ])('says why a photo was not taken (%s), and it still waits', async (code, words) => {
    actions.takePhotoAction.mockResolvedValue({ ok: false, code });
    await showList();
    await press(labelled(`${p.take}: a.jpg`));
    expect(cards()).toHaveLength(2);
    expect(cards()[0]!.querySelector('[role="alert"]')!.textContent).toBe(words);
  });

  it('says of a photo that waits no more that it doesn\'t, and takes it off', async () => {
    actions.takePhotoAction.mockResolvedValue({ ok: false, code: 'gone' });
    await showList();
    await press(labelled(`${p.take}: a.jpg`));
    expect(cards()).toHaveLength(1);
    expect(card().querySelector('[role="status"]')!.textContent).toBe('Bíður ekki lengur yfirferðar: a.jpg');
  });

  it('„Hafna“ asks first, with the safe choice in focus', async () => {
    actions.declinePhotoAction.mockResolvedValue({ ok: true, taken: false });
    await showList();
    await press(labelled(`${p.decline}: a.jpg`));
    expect(dialog()!.textContent).toContain('Myndinni „a.jpg“ er eytt strax.');
    expect(document.activeElement).toBe(button(t.publish.cancel));
    await press(button(t.publish.cancel));
    expect(actions.declinePhotoAction).not.toHaveBeenCalled();
    expect(cards()).toHaveLength(2);
    await press(labelled(`${p.decline}: a.jpg`));
    await press(button(p.declineConfirm));
    expect(cards()).toHaveLength(1);
    expect(card().querySelector('[role="status"]')!.textContent).toBe('Mynd hafnað: a.jpg');
    expect(document.activeElement).toBe(cards()[0]);
  });

  it('says a refusal to decline inside the question, and that a photo was in the library already', async () => {
    actions.declinePhotoAction.mockResolvedValueOnce({ ok: false, code: 'busy' }).mockResolvedValue({ ok: true, taken: true });
    await showList();
    await press(labelled(`${p.decline}: a.jpg`));
    await press(button(p.declineConfirm));
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe(p.errors.busy);
    await press(button(p.declineConfirm));
    expect(card().querySelector('[role="status"]')!.textContent).toContain('Komin í safnið: a.jpg');
  });

  it('says of a photo that waits no more when it is declined that it doesn\'t, not that it was declined', async () => {
    actions.declinePhotoAction.mockResolvedValue({ ok: false, code: 'gone' });
    await showList();
    await press(labelled(`${p.decline}: a.jpg`));
    await press(button(p.declineConfirm));
    expect(dialog()).toBeNull();
    expect(cards()).toHaveLength(1);
    expect(card().querySelector('[role="status"]')!.textContent).toBe('Bíður ekki lengur yfirferðar: a.jpg');
  });

  it('names a photo that came without a name, and one somebody is taking', async () => {
    await showList({}, [photo('a', { file_name: null, being_taken: true })]);
    expect(cards()[0]!.textContent).toContain(p.unnamed);
    expect(cards()[0]!.textContent).toContain(p.beingTaken);
  });
});

describe('the words', () => {
  const none = { shape: null, min_width: null, min_height: null };
  it('say the shape and the size that are asked for, and nothing where neither is', () => {
    expect(asksFor(none)).toEqual([]);
    expect(asksFor({ shape: 'square', min_width: 800, min_height: 600 })).toEqual(['Ferningur', 'Minnst 800 × 600 px']);
    expect(asksFor({ ...none, min_height: 600 })).toEqual(['Minnst 600 px á hæð']);
  });

  it.each([
    [{ ...none }, { width: 1, height: 1 }, []],
    [{ ...none, min_width: 800 }, { width: 800, height: 10 }, []],
    [{ ...none, min_width: 800 }, { width: 799, height: 2000 }, [p.smaller]],
    [{ ...none, min_height: 800 }, { width: 2000, height: 799 }, [p.smaller]],
    [{ ...none, shape: 'square' as const }, { width: 1000, height: 980 }, []],
    [{ ...none, shape: 'square' as const }, { width: 1000, height: 900 }, [p.otherShape]],
    [{ ...none, shape: 'landscape' as const }, { width: 900, height: 1000 }, [p.otherShape]],
    [{ ...none, shape: 'portrait' as const }, { width: 900, height: 1200 }, []],
  ])('%o of a photo of %o', (asked, size, words) => {
    expect(differsFrom(asked, size)).toEqual(words);
  });

  it('have a sentence for every failure', () => {
    for (const code of ['invalid', 'auth', 'error', 'off', 'too_many', 'last_day', 'busy', 'gone', 'unusable'] as const) expect(failureWords(code, new Date(NOW))).toMatch(/^\p{Lu}.*\.$/u);
  });
});

describe('the addresses', () => {
  it('are asked for as many at a time as the action takes', async () => {
    const sign = vi.fn(async (ids: string[]) => ({ ok: true as const, urls: Object.fromEntries(ids.slice(1).map((id) => [id, id])) }));
    let view!: TrayView;
    const addresses = new TrayAddresses(sign, (next) => (view = next));
    for (let i = 0; i < 45; i += 1) addresses.ask(String(i));
    await vi.advanceTimersByTimeAsync(50);
    expect(sign.mock.calls.map(([ids]) => ids.length)).toEqual([40, 5]);
    // One the answer leaves out waits no more.
    expect([...view.without]).toEqual(['0', '40']);
    expect(view.addresses.size).toBe(43);
  });
});

// @vitest-environment jsdom
// The address an entry will have, on its page (decision 122.6): when it is there and when it is read again, and what the question
// says and sends. In a browser: e2e/chosen-address.spec.ts.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('@/app/(editor)/t/[tenant]/address-actions', () => ({ chooseAddressAction: vi.fn(), automaticAddressAction: vi.fn(), readAddressAction: vi.fn() }));
const { useAddress } = await import('../form/use-address');
const { AddressLine, AddressQuestion } = await import('../form/ChooseAddress');
type Options = Parameters<typeof useAddress>[0];
type Address = import('../address').Address;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const a = t.address;
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const address = (slug: string | null, chosen = false, offered = true): Address => ({ before: 'https://vefur.is/verk/', after: '', slug, chosen, offered });

let container: HTMLDivElement;
let root: Root;
let options: Options;
let closed: number;
/** What the form last saved as its title, before React has drawn it. */
let saved: string | null;
const load = vi.fn<NonNullable<Options['load']>>();
const choose = vi.fn<NonNullable<Options['choose']>>();
const automatic = vi.fn<NonNullable<Options['automatic']>>();
const settle = vi.fn(async () => true);

let shown: ReturnType<typeof useAddress>['shown'];
let title: unknown;
function Page({ asks = false, ...props }: Options & { asks?: boolean }) {
  const { addressing, ...rest } = useAddress(props);
  shown = rest.shown;
  if (!addressing) return <p>engin</p>;
  return (
    <>
      <AddressLine addressing={addressing} title={title} blocked={false} onChange={() => undefined} />
      {asks ? <AddressQuestion addressing={addressing} title={title} blocked={false} close={() => void (closed += 1)} lock={() => undefined} /> : null}
    </>
  );
}
const draw = (over: Partial<Options & { asks: boolean }> = {}) => act(async () => root.render(<Page {...options} {...over} />));
const line = () => container.querySelector('[data-testid="address-line"]');
const input = () => container.querySelector('input')!;
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
const press = (words: string) => act(async () => [...container.querySelectorAll('button')].find((b) => b.textContent === words)!.click());

beforeEach(() => {
  vi.clearAllMocks();
  closed = 0;
  title = 'Verk';
  saved = null;
  load.mockResolvedValue(address('verk'));
  options = { entryId: ENTRY, offered: true, initial: address('verk'), published: false, publishing: false, savedTitle: null, titleNow: () => saved, settle, load, choose, automatic };
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('the line', () => {
  it('shows the whole address, and nothing where it can’t be chosen, before the entry is made, or from the first publication on', async () => {
    await draw();
    expect(line()!.textContent).toBe(`${a.will} https://vefur.is/verk/verk${a.change}`);
    for (const over of [{ offered: false }, { entryId: null }]) {
      await draw(over);
      expect(container.textContent).toBe('engin');
    }
    await draw({ published: true });
    await draw({ published: false });
    expect(container.textContent).toBe('engin');
  });

  it('is read again when the saved title changes and when a new entry is made, and the newest answer wins', async () => {
    await draw();
    expect(load).not.toHaveBeenCalled();
    let late!: (value: Address) => void;
    load.mockReturnValueOnce(new Promise((resolve) => (late = resolve))).mockResolvedValueOnce(address('nyjast'));
    await draw({ savedTitle: 'Nýtt' });
    await draw({ savedTitle: 'Nýjast' });
    await act(async () => late(address('nytt')));
    expect(line()!.textContent).toContain('/verk/nyjast');
    await draw({ savedTitle: 'Nýjast' });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('waits while a publish is on its way, and is read once it ended without a publication', async () => {
    await draw();
    await draw({ publishing: true, savedTitle: 'Nýtt' });
    expect(load).not.toHaveBeenCalled();
    await draw({ publishing: false, savedTitle: 'Nýtt' });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('says why there is none yet, and that it could not be read', async () => {
    options.initial = address(null);
    for (const [typed, words] of [[undefined, a.untitled], ['  ', a.untitled], ['???', a.unusable], ['Verk', a.unsaved]] as const) {
      title = typed;
      await draw();
      expect(line()!.textContent).toContain(words);
    }
    load.mockResolvedValueOnce(undefined);
    await draw({ savedTitle: 'Nýtt' });
    expect(line()!.textContent).toContain(a.notRead);
  });
});

describe('the question', () => {
  it('shows what the typed words become, saves them, and closes', async () => {
    choose.mockResolvedValue({ ok: true, address: address('ny-slod', true) });
    await draw({ asks: true });
    expect(input().value).toBe('verk');
    await type('Ný slóð');
    expect(container.querySelector('[data-testid="address-whole"]')!.textContent).toBe(`${a.will} https://vefur.is/verk/ny-slod`);
    await press(a.save);
    expect(choose).toHaveBeenCalledWith(ENTRY, 'Ný slóð');
    expect(closed).toBe(1);
    expect(line()!.textContent).toContain('/verk/ny-slod');
  });

  it('says why it was not saved, and stays open', async () => {
    await draw({ asks: true });
    for (const [code, words] of [['taken', a.taken], ['scheduled', a.scheduled], ['published', a.published], ['trashed', a.trashed]] as const) {
      choose.mockResolvedValueOnce({ ok: false, code });
      await press(a.save);
      expect(container.querySelector('[role="alert"]')!.textContent).toBe(words);
    }
    choose.mockRejectedValueOnce(new Error('offline'));
    await press(a.save);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(a.failed);
    expect(closed).toBe(0);
  });

  it('offers the automatic one only where one was chosen, and saves what waits in the form first', async () => {
    await draw({ asks: true });
    expect(container.textContent).not.toContain(a.automatic);
    load.mockResolvedValue(address('valin', true));
    await draw({ asks: false });
    await draw({ asks: true });
    const order: string[] = [];
    settle.mockImplementationOnce(async () => (order.push('settle'), true));
    automatic.mockImplementationOnce(async () => (order.push('automatic'), { ok: true, address: address('verk') }));
    await press(a.automatic);
    expect(order).toEqual(['settle', 'automatic']);
    expect(closed).toBe(1);
  });

  it('a refusal, and an answer that never came, leave the line at what the entry has now', async () => {
    await draw({ asks: true });
    for (const answer of [() => choose.mockResolvedValueOnce({ ok: false, code: 'taken' }), () => choose.mockResolvedValueOnce({ ok: false, code: 'error' }), () => choose.mockRejectedValueOnce(new Error('offline'))]) {
      load.mockResolvedValue(address(`annars-${load.mock.calls.length}`, true));
      answer();
      await press(a.save);
      expect(line()!.textContent).toContain(`/verk/${(await load.mock.results.at(-1)!.value as Address).slug}`);
    }
  });

  it('says that the entry is in the trash, or published, and never one for the other', async () => {
    load.mockResolvedValue('trashed');
    await draw({ asks: true });
    expect(container.textContent).toContain(a.trashed);
    expect(container.textContent).not.toContain(a.published);
    load.mockResolvedValue('published');
    await draw();
    await draw({ asks: true });
    expect(container.textContent).toContain(a.published);
  });
});

describe('a module that no longer lets one be chosen', () => {
  it('the one that was chosen can be given up at the line, and nothing else; then the line is gone', async () => {
    options.initial = address('valin', true, false);
    await draw();
    expect(line()!.textContent).toBe(`${a.will} https://vefur.is/verk/valin${a.automatic}`);
    automatic.mockResolvedValueOnce({ ok: false, code: 'scheduled' });
    await press(a.automatic);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(a.scheduled);
    await act(async () => undefined);
    load.mockResolvedValue(address('valin', true, false));
    automatic.mockResolvedValueOnce({ ok: true, address: null });
    await draw({ savedTitle: 'x' });
    await press(a.automatic);
    expect(line()).toBeNull();
  });
});

// „Birta“ and a time for it, from a page whose address is an older one.
describe('what a publication carries', () => {
  const request = vi.fn(async (_shown: unknown) => ({ requestId: 'r' }) as { requestId: string } | { error: 'address_changed' });
  const publish = (first = true) => act(async () => void (await shown.ask(ENTRY, first, request)));
  const pressed = async () => {
    shown.press();
    await publish();
  };
  beforeEach(() => void request.mockClear());

  it('two pages: the address this page shows, though another has been chosen since; and after the refusal it shows that one', async () => {
    await draw();
    request.mockResolvedValueOnce({ error: 'address_changed' });
    load.mockResolvedValue(address('annars', true));
    await pressed();
    expect(request).toHaveBeenCalledWith({ slug: 'verk', chosen: false });
    expect(line()!.textContent).toContain('/verk/annars');
  });

  it('a title saved on the way: the new address is on the page before the request goes, and is the one it carries', async () => {
    await draw();
    load.mockResolvedValue(address('nyr-titill'));
    saved = 'Nýr titill';
    let then: string | undefined;
    request.mockImplementationOnce(async () => ((then = line()!.textContent!), { requestId: 'r' }));
    await pressed();
    expect(then).toContain('/verk/nyr-titill');
    expect(request).toHaveBeenCalledWith({ slug: 'nyr-titill', chosen: false });
    expect(load).toHaveBeenCalledTimes(1);
  });

  // The autosave has saved the title and the page is reading its address as „Birta“ is pressed: nobody else touched anything.
  describe('a title saved just before the press, whose address is still being read', () => {
    let answer: (value: Address) => void;
    beforeEach(async () => {
      await draw();
      load.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      saved = 'Nýr titill';
      await draw({ savedTitle: 'Nýr titill' });
      expect(load).toHaveBeenCalledTimes(1);
      expect(line()!.textContent).toContain('/verk/verk');
    });

    it('carries the address of that title, shown before the request goes, whenever the read answers', async () => {
      load.mockResolvedValue(address('nyr-titill'));
      let then: string | undefined;
      request.mockImplementationOnce(async () => ((then = line()!.textContent!), { requestId: 'r' }));
      await pressed();
      expect(request).toHaveBeenCalledWith({ slug: 'nyr-titill', chosen: false });
      expect(then).toContain('/verk/nyr-titill');
      // The older read's answer comes last, and changes nothing.
      await act(async () => answer(address('verk')));
      expect(line()!.textContent).toContain('/verk/nyr-titill');
    });

    it('the same where it answers while the press still saves what waits', async () => {
      shown.press();
      await act(async () => answer(address('nyr-titill')));
      load.mockResolvedValue(address('nyr-titill'));
      await publish();
      expect(request).toHaveBeenCalledWith({ slug: 'nyr-titill', chosen: false });
    });

    it('an address somebody chose meanwhile is not taken as shown, whenever the read answers', async () => {
      load.mockResolvedValue(address('annars', true));
      await pressed();
      expect(request).toHaveBeenLastCalledWith({ slug: 'verk', chosen: false });
    });

    it('nor, where it answers while the press still saves', async () => {
      shown.press();
      load.mockResolvedValue(address('annars', true));
      await act(async () => answer(address('annars', true)));
      await publish();
      expect(request).toHaveBeenLastCalledWith({ slug: 'verk', chosen: false });
    });
  });

  it('a choice given up elsewhere is not taken as the title’s, though this page saved one', async () => {
    options.initial = address('valin', true);
    await draw();
    shown.press();
    load.mockResolvedValue(address('nyr-titill'));
    saved = 'Nýr titill';
    await publish();
    expect(request).toHaveBeenLastCalledWith({ slug: 'valin', chosen: true });
  });

  it('with the option turned off, a choice given up elsewhere and a title saved here: what was shown, so that the server refuses, and then none', async () => {
    options.initial = address('valin', true, false);
    await draw();
    shown.press();
    load.mockResolvedValue(null);
    saved = 'Nýr titill';
    request.mockResolvedValueOnce({ error: 'address_changed' });
    await publish();
    expect(request).toHaveBeenLastCalledWith({ slug: 'valin', chosen: true });
    expect(line()).toBeNull();
    // Told once: pressed again, the page shows no address and sends none.
    await pressed();
    expect(request).toHaveBeenLastCalledWith(undefined);
  });

  it('sends none where there is none to choose, though a title was saved: a new entry of such a type, and an automatic one as the option goes', async () => {
    load.mockResolvedValue(null);
    for (const initial of [null, address('verk')]) {
      options.initial = initial;
      await act(async () => root.unmount());
      root = createRoot(container);
      saved = null;
      await draw();
      shown.press();
      saved = 'Nýr titill';
      await publish();
      expect(request).toHaveBeenLastCalledWith(undefined);
    }
  });

  it('a title saved on the way, and another address chosen meanwhile: what the page showed, so that the server refuses', async () => {
    await draw();
    load.mockResolvedValue(address('annars', true));
    saved = 'Nýr titill';
    await pressed();
    expect(request).toHaveBeenCalledWith({ slug: 'verk', chosen: false });
  });

  it('after a refused choice: what the line shows by then', async () => {
    await draw({ asks: true });
    load.mockResolvedValue(address('annars', true));
    choose.mockResolvedValueOnce({ ok: false, code: 'taken' });
    await press(a.save);
    expect(line()!.textContent).toContain('/verk/annars');
    await pressed();
    expect(request).toHaveBeenCalledWith({ slug: 'annars', chosen: true });
  });

  it('a new entry, made by the press: its address is read first; one that somebody chose is not taken as shown', async () => {
    options = { ...options, entryId: null, initial: null };
    await draw();
    await pressed();
    expect(request).toHaveBeenLastCalledWith({ slug: 'verk', chosen: false });
    load.mockResolvedValue(address('annars', true));
    await act(async () => root.unmount());
    root = createRoot(container);
    await draw();
    await pressed();
    expect(request).toHaveBeenLastCalledWith({ slug: null, chosen: false });
  });

  it('an address that can’t be read stops it; the answer to what was asked first carries the first press’s; a lost answer reads it again', async () => {
    options.initial = undefined;
    load.mockResolvedValue(undefined);
    await draw();
    await pressed();
    expect(request).not.toHaveBeenCalled();
    load.mockResolvedValue(address('verk'));
    await pressed();
    load.mockResolvedValue(address('annars', true));
    shown.press();
    await publish(false);
    expect(request).toHaveBeenLastCalledWith({ slug: 'verk', chosen: false });
    request.mockRejectedValueOnce(new Error('offline'));
    await act(async () => void (await shown.ask(ENTRY, false, request).catch(() => undefined)));
    expect(line()!.textContent).toContain('/verk/annars');
  });
});

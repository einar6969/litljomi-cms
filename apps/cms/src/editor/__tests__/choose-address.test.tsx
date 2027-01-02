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
const address = (slug: string | null, chosen = false): Address => ({ before: 'https://vefur.is/verk/', after: '', slug, chosen });

let container: HTMLDivElement;
let root: Root;
let options: Options;
let closed: number;
const load = vi.fn<NonNullable<Options['load']>>();
const choose = vi.fn<NonNullable<Options['choose']>>();
const automatic = vi.fn<NonNullable<Options['automatic']>>();
const settle = vi.fn(async () => true);

function Page({ asks = false, ...props }: Options & { asks?: boolean }) {
  const addressing = useAddress(props);
  if (!addressing) return <p>engin</p>;
  return (
    <>
      <AddressLine addressing={addressing} blocked={false} onChange={() => undefined} />
      {asks ? <AddressQuestion addressing={addressing} blocked={false} close={() => void (closed += 1)} lock={() => undefined} /> : null}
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
  load.mockResolvedValue(address('verk'));
  options = { entryId: ENTRY, offered: true, initial: address('verk'), published: false, publishing: false, savedTitle: null, settle, load, choose, automatic };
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

  it('says that there is none yet, or that it could not be read', async () => {
    options.initial = address(null);
    await draw();
    expect(line()!.textContent).toContain(a.none);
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
    for (const [code, words] of [['taken', a.taken], ['scheduled', a.scheduled], ['published', a.published]] as const) {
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
});

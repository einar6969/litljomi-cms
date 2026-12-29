// @vitest-environment jsdom
// The request for help inside the „Hjálp“ dialog (ui/HelpRequest; SV-01): offered only where the tenant's
// layout says so, what it sends, and what it says when the sending fails. With it off the dialog is as
// help-dialog.test.tsx describes it. The browser's side is e2e/help-dialog.spec.ts.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HelpRequest, HelpResult } from '@/lib/help-request';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};

const { HelpDialog } = await import('../HelpDialog');
const { HelpRequests } = await import('../HelpRequest');
const { HelpPageProvider } = await import('../HelpLink');
const { t } = await import('@/i18n/is');
const r = t.app.helpDialog.request;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  window.history.replaceState(null, '', '/t/bakari/frettir/jol');
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const send = vi.fn<(request: HelpRequest) => Promise<HelpResult>>();
// A block, not an expression: what a hook returns is run as its cleanup, and this would be the mock itself.
beforeEach(() => {
  send.mockReset().mockResolvedValue({ ok: true });
});

async function open(offered: Promise<boolean> | boolean | null) {
  const dialog = <HelpDialog />;
  await act(async () => root.render(offered === null ? dialog : <HelpRequests offered={offered} send={send}>{dialog}</HelpRequests>));
  await act(async () => container.querySelector('button')!.click());
}
const dialog = () => document.querySelector<HTMLDialogElement>('dialog[data-testid="help-dialog"]')!;
const form = () => dialog().querySelector<HTMLFormElement>('form[data-testid="help-request"]');
const box = () => dialog().querySelector('textarea')!;
const submit = () => form()!.querySelector<HTMLButtonElement>('button[type="submit"]')!;
async function write(text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(box(), text);
    box().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const press = () => act(async () => form()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));

describe('where it is not offered, the dialog is as it was', () => {
  it.each([
    ['outside a tenant', null],
    ['with the switch off', false],
    ['with the switch off, answered later', Promise.resolve(false)],
  ])('%s: no form, the address and its two controls', async (_where, offered) => {
    await open(offered);
    expect(form()).toBeNull();
    expect(dialog().querySelector('textarea')).toBeNull();
    expect(dialog().textContent).not.toContain(r.or);
    expect(dialog().querySelector('code')!.textContent).toBe(t.app.helpEmail);
    expect(dialog().querySelector('a')!.getAttribute('href')).toBe(`mailto:${t.app.helpEmail}`);
    expect([...dialog().querySelectorAll('.help-dialog-body > *')].map((el) => el.tagName)).toEqual(['P', 'DIV', 'DIV']);
  });

  it('while the answer is still on its way there is no form, and the address is there', async () => {
    await open(new Promise<boolean>(() => undefined));
    expect(form()).toBeNull();
    expect(dialog().querySelector('code')!.textContent).toBe(t.app.helpEmail);
  });
});

describe('where it is offered', () => {
  it('the form stands over the address, which stays as the other way', async () => {
    await open(Promise.resolve(true));
    expect(form()).not.toBeNull();
    expect(form()!.querySelector('label')!.textContent).toContain(r.label);
    expect(dialog().textContent).toContain(r.attached);
    expect(dialog().textContent).toContain(r.or);
    expect(dialog().querySelector('code')!.textContent).toBe(t.app.helpEmail);
    expect(box().maxLength).toBe(2000);
    expect(box().getAttribute('aria-describedby')).toBe(`${box().id}-help`);
  });

  it('nothing can be sent until something is written', async () => {
    await open(true);
    expect(submit().disabled).toBe(true);
    await write('   ');
    expect(submit().disabled).toBe(true);
    await press();
    expect(send).not.toHaveBeenCalled();
    await write('Hjálp');
    expect(submit().disabled).toBe(false);
  });

  it('sends the words with the page it is on and the window, and then says that it arrived', async () => {
    await open(true);
    await write('Myndin birtist ekki.');
    await press();
    expect(send.mock.calls).toEqual([[{ text: 'Myndin birtist ekki.', path: '/t/bakari/frettir/jol', width: window.innerWidth, height: window.innerHeight }]]);
    expect(form()).toBeNull();
    const sent = dialog().querySelector('[data-testid="help-request-sent"]')!;
    expect(sent.textContent).toBe(r.sent);
    expect(sent.getAttribute('role')).toBe('status');
    expect(dialog().querySelector('code')!.textContent).toBe(t.app.helpEmail);
  });

  it.each<[string, HelpResult, string]>([
    ['the mail could not be sent', { ok: false, code: 'send_failed' }, r.failed],
    ['the server failed', { ok: false, code: 'error' }, r.failed],
    ['the session ended', { ok: false, code: 'auth' }, r.unavailable],
    ['the form was switched off meanwhile', { ok: false, code: 'off' }, r.unavailable],
    ['the limit is reached', { ok: false, code: 'rate_limited' }, r.rateLimited],
  ])('%s: it says so in place, keeps the words, and the address is still there', async (_what, result, message) => {
    send.mockResolvedValue(result);
    await open(true);
    await write('Myndin birtist ekki.');
    await press();
    expect(box().value).toBe('Myndin birtist ekki.');
    const error = dialog().querySelector(`#${CSS.escape(`${box().id}-error`)}`)!;
    expect(error.textContent).toBe(message);
    expect(box().getAttribute('aria-describedby')).toBe(`${box().id}-help ${box().id}-error`);
    expect(dialog().querySelector('[data-testid="help-request-sent"]')).toBeNull();
    expect(dialog().querySelector('code')!.textContent).toBe(t.app.helpEmail);
    expect(submit().disabled).toBe(false);
  });

  it('a request that never reaches the server is a failure like any other', async () => {
    send.mockRejectedValue(new Error('offline'));
    await open(true);
    await write('Hjálp');
    await press();
    expect(dialog().textContent).toContain(r.failed);
    expect(box().value).toBe('Hjálp');
  });

  it('is sent once while it is on its way', async () => {
    let done!: (result: HelpResult) => void;
    send.mockReturnValue(new Promise<HelpResult>((resolve) => (done = resolve)));
    await open(true);
    await write('Hjálp');
    await press();
    expect(submit().disabled).toBe(true);
    expect(submit().textContent).toBe(r.sending);
    await press();
    expect(send).toHaveBeenCalledTimes(1);
    await act(async () => done({ ok: true }));
    expect(dialog().textContent).toContain(r.sent);
  });
});

// docs/design-system.md, "Dialogs": a dialog can't be closed while its request is answered, and a refusal
// is said inside it. Closed too early, a failure would never be said and the words would be gone.
describe('while a request is on its way', () => {
  let done!: (result: HelpResult) => void;
  async function sending() {
    send.mockReturnValue(new Promise<HelpResult>((resolve) => (done = resolve)));
    await act(async () =>
      root.render(
        <HelpPageProvider href="/t/bakari/help">
          <HelpRequests offered send={send}>
            <HelpDialog />
          </HelpRequests>
        </HelpPageProvider>,
      ),
    );
    await act(async () => container.querySelector('button')!.click());
    await write('Myndin birtist ekki.');
    await press();
    expect(submit().textContent).toBe(r.sending);
  }
  const guide = () => dialog().querySelector<HTMLAnchorElement>('[data-testid="help-guide"]')!;
  const closeButton = () => dialog().querySelector<HTMLButtonElement>(`button[aria-label="${t.app.helpDialog.close}"]`)!;
  const ways: [string, () => void][] = [
    ['Escape', () => dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))],
    ["the browser's own way to dismiss it", () => dialog().dispatchEvent(new Event('cancel', { cancelable: true }))],
    ['the close button', () => closeButton().click()],
    [
      'the backdrop',
      () => {
        dialog().dispatchEvent(new Event('pointerdown', { bubbles: true }));
        dialog().click();
      },
    ],
  ];
  /** Long enough for a dialog that is closing to have run its exit and unmounted. */
  const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 400))));

  it.each(ways)('%s does not close it, a failure is said and the words are there, and then it closes', async (_way, close) => {
    await sending();
    await act(async () => close());
    await settle();
    expect(dialog()).not.toBeNull();
    await act(async () => done({ ok: false, code: 'send_failed' }));
    expect(dialog().textContent).toContain(r.failed);
    expect(box().value).toBe('Myndin birtist ekki.');
    await act(async () => close());
    await settle();
    expect(dialog()).toBeNull();
  });

  // The pressed button is disabled while it sends, so the focus falls to the page and Escape is not the
  // dialog's to hear: the browser would close it by itself, whatever the page's own lock says.
  // It goes no further either: below the sidebar's breakpoint the drawer behind the dialog closes on it.
  it('Escape pressed outside it is stopped too, and only then', async () => {
    await sending();
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    const press = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press()).toBe(true);
    expect(behind).not.toHaveBeenCalled();
    await act(async () => done({ ok: false, code: 'send_failed' }));
    expect(press()).toBe(false);
    expect(behind).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', behind);
  });

  it('a browser that closes it all the same finds it opened again', async () => {
    await sending();
    await act(async () => {
      dialog().removeAttribute('open');
      dialog().dispatchEvent(new Event('close'));
    });
    expect(dialog().hasAttribute('open')).toBe(true);
    await act(async () => done({ ok: false, code: 'send_failed' }));
    expect(dialog().textContent).toContain(r.failed);
  });

  it('the link to the help page is held back too, and leads there again once the answer has come', async () => {
    await sending();
    const native = vi.fn();
    dialog().close = native;
    expect(guide().getAttribute('aria-disabled')).toBe('true');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => void guide().dispatchEvent(click));
    expect(click.defaultPrevented).toBe(true);
    expect(native).not.toHaveBeenCalled();
    await act(async () => done({ ok: false, code: 'error' }));
    expect(guide().hasAttribute('aria-disabled')).toBe(false);
    // Here the router would follow it; a listener of the page's own keeps jsdom from navigating.
    dialog().addEventListener('click', (event) => event.preventDefault());
    await act(async () => guide().click());
    expect(native).toHaveBeenCalledTimes(1);
  });

  it('a connection that hangs lets go after three quarters of a minute, says so, and a late answer changes nothing', async () => {
    vi.useFakeTimers();
    try {
      await sending();
      await act(async () => vi.advanceTimersByTimeAsync(44_000));
      expect(submit().textContent).toBe(r.sending);
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      expect(dialog().textContent).toContain(r.failed);
      expect(dialog().querySelector('code')!.textContent).toBe(t.app.helpEmail);
      expect(box().value).toBe('Myndin birtist ekki.');
      expect(closeButton().disabled).toBe(false);
      await act(async () => done({ ok: true }));
      expect(dialog().textContent).toContain(r.failed);
      expect(box().value).toBe('Myndin birtist ekki.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('nothing can be added to the words, which would be gone when it arrives', async () => {
    await sending();
    expect(box().readOnly).toBe(true);
    await act(async () => done({ ok: false, code: 'send_failed' }));
    expect(box().readOnly).toBe(false);
  });

  it('a request that never reached the server lets go of the dialog too, and so does one that arrived', async () => {
    await sending();
    expect(closeButton().disabled).toBe(true);
    await act(async () => done({ ok: true }));
    expect(dialog().textContent).toContain(r.sent);
    expect(closeButton().disabled).toBe(false);
    send.mockRejectedValue(new Error('offline'));
    await act(async () => closeButton().click());
    await settle();
    await act(async () => container.querySelector('button')!.click());
    await write('Hjálp');
    await press();
    expect(dialog().textContent).toContain(r.failed);
    expect(closeButton().disabled).toBe(false);
  });
});

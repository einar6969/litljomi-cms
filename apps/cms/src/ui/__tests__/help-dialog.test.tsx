// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has the element but not its modal behaviour.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};

const { HelpDialog } = await import('../HelpDialog');

const EMAIL = 'einsi@vefstjorn.is';
let container: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<HelpDialog />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
});

const trigger = () => container.querySelector('button')!;
const dialog = () => document.querySelector<HTMLDialogElement>('dialog[data-testid="help-dialog"]');
const open = async () => {
  trigger().focus();
  await act(async () => trigger().click());
};
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find((b) => b.getAttribute('aria-label') === label)!;
const status = () => document.querySelector('[data-testid="help-copied"]')!;

describe('the help dialog', () => {
  it('is closed until the sidebar button is pressed, and the button keeps its label', () => {
    expect(trigger().textContent).toBe('Hjálp');
    expect(dialog()).toBeNull();
  });

  it('opens with the title, body, address and a mailto link', async () => {
    await open();
    const d = dialog()!;
    expect(d.open).toBe(true);
    expect(d.querySelector('h2')!.textContent).toBe('Vantar þig aðstoð?');
    expect(d.textContent).toContain('Ef þú þarft aðstoð við vefstjórnina eða vilt breyta einhverju sem ekki er hægt að breyta hér, geturðu sent Litljóma tölvupóst.');
    expect(d.querySelector('code')!.textContent).toBe(EMAIL);
    const link = d.querySelector('a')!;
    expect(link.textContent).toBe('Senda tölvupóst');
    expect(link.getAttribute('href')).toBe(`mailto:${EMAIL}`);
    expect(button('Afrita netfang')).toBeTruthy();
  });

  it('has the copy button beside the address, named for what it does', async () => {
    await open();
    expect(button('Afrita netfang').parentElement!.querySelector('code')!.textContent).toBe(EMAIL);
  });

  it('is named by its title and described by its body', async () => {
    await open();
    const d = dialog()!;
    expect(document.getElementById(d.getAttribute('aria-labelledby')!)!.textContent).toBe('Vantar þig aðstoð?');
    expect(document.getElementById(d.getAttribute('aria-describedby')!)!.textContent).toContain('Ef þú þarft aðstoð');
  });

  it('confirms in a live region once the address is copied', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await open();
    expect(status().getAttribute('aria-live')).toBe('polite');
    await act(async () => button('Afrita netfang').click());
    expect(writeText).toHaveBeenCalledWith(EMAIL);
    expect(status().textContent).toBe('Netfang afritað');
  });

  it('does not claim a copy when the clipboard refuses, and selects the address instead', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) }, configurable: true });
    await open();
    await act(async () => button('Afrita netfang').click());
    expect(status().textContent).toBe('');
    expect(window.getSelection()!.toString()).toBe(EMAIL);
  });

  it('does not claim a copy when there is no clipboard API', async () => {
    await open();
    await act(async () => button('Afrita netfang').click());
    expect(status().textContent).toBe('');
    expect(window.getSelection()!.toString()).toBe(EMAIL);
  });

  it('closes on Escape and returns focus to the button', async () => {
    await open();
    await act(async () => {
      dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('closes with the close button', async () => {
    await open();
    await act(async () => document.querySelector<HTMLButtonElement>('dialog button[aria-label="Loka"]')!.click());
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });
});

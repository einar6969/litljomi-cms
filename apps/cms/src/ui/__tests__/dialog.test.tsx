// @vitest-environment jsdom
// ui/Dialog: closes on Escape and its close button, but not while its content has locked it (a
// request on its way whose answer is said inside).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { Dialog } from '../Dialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const dialog = () => document.body.querySelector('dialog')!;
const escape = () => dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
const closeButton = () => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${t.app.helpDialog.close}"]`)!;

describe('Dialog', () => {
  it('opens with the focus on the control marked data-autofocus, and closes on Escape', async () => {
    const onClosed = vi.fn();
    await act(async () => root.render(<Dialog title="Spurning" onClosed={onClosed}>{() => <button data-autofocus="">Hætta við</button>}</Dialog>));
    expect(document.activeElement?.textContent).toBe('Hætta við');
    await act(async () => escape());
    expect(onClosed).toHaveBeenCalledOnce();
  });

  it('stays open while locked, Escape and the close button included, and closes once unlocked', async () => {
    const onClosed = vi.fn();
    let lock: (locked: boolean) => void = () => undefined;
    await act(async () => root.render(<Dialog title="Spurning" onClosed={onClosed}>{(_close, l) => ((lock = l), <p>Eyði…</p>)}</Dialog>));
    await act(async () => lock(true));
    await act(async () => escape());
    expect(closeButton().disabled).toBe(true);
    expect(onClosed).not.toHaveBeenCalled();
    await act(async () => lock(false));
    await act(async () => closeButton().click());
    expect(onClosed).toHaveBeenCalledOnce();
  });
});

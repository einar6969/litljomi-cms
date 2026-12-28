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

  it('in a second step Escape goes back to the first, and only then closes', async () => {
    const onClosed = vi.fn();
    const onBack = vi.fn();
    const at = (step: boolean) => (
      <Dialog title="Velja mynd" onClosed={onClosed} back={step ? { label: 'Myndasafn', onBack } : undefined}>
        {() => <p>Myndir</p>}
      </Dialog>
    );
    await act(async () => root.render(at(false)));
    await act(async () => root.render(at(true)));
    // The way back takes the focus; the dialog keeps its name.
    expect(document.activeElement?.textContent).toBe('Myndasafn');
    expect(document.getElementById(dialog().getAttribute('aria-labelledby')!)!.textContent).toBe('Velja mynd');
    await act(async () => escape());
    expect(onBack).toHaveBeenCalledOnce();
    expect(onClosed).not.toHaveBeenCalled();
    await act(async () => root.render(at(false)));
    await act(async () => escape());
    expect(onClosed).toHaveBeenCalledOnce();
  });

  it('a step with its own heading: the heading takes the focus, and nothing goes back while locked', async () => {
    const onBack = vi.fn();
    let lock: (locked: boolean) => void = () => undefined;
    const at = (step: boolean) => (
      <Dialog title={step ? 'Útgáfan' : 'Fyrri útgáfur'} onClosed={vi.fn()} back={step ? { label: 'Fyrri útgáfur', onBack, titled: true } : undefined}>
        {(_close, l) => ((lock = l), <p>Efni</p>)}
      </Dialog>
    );
    await act(async () => root.render(at(false)));
    await act(async () => root.render(at(true)));
    expect(document.activeElement?.tagName).toBe('H2');
    expect(document.activeElement?.textContent).toBe('Útgáfan');
    expect(dialog().querySelector('.dlg-title')!.className).not.toContain('sr-only');
    const wayBack = dialog().querySelector<HTMLButtonElement>('.dlg-back')!;
    await act(async () => lock(true));
    await act(async () => escape());
    expect(wayBack.disabled).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
    await act(async () => lock(false));
    await act(async () => wayBack.click());
    expect(onBack).toHaveBeenCalledOnce();
  });
});

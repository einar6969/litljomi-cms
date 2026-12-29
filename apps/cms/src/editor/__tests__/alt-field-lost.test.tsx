// @vitest-environment jsdom
// What a paste into an alt text had no room for belongs to the image it was pasted for (WR-03): the
// same control is shown for the next image of a gallery, or the next file of the picker.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AltField } from '@/ui/AltField';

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

describe('AltField', () => {
  const show = (about: string) => act(async () => root.render(<AltField id="alt" about={about} value="" fromLibrary={false} maxLength={5} onChange={() => undefined} />));
  const lost = () => container.querySelector('[data-testid="alt-lost"]');

  it('forgets what did not fit when the image it was about changes', async () => {
    await show('a');
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => 'x'.repeat(9) } });
    await act(async () => container.querySelector('input')!.dispatchEvent(event));
    expect(lost()).not.toBeNull();
    // The same image, drawn again: still said.
    await show('a');
    expect(lost()).not.toBeNull();
    await show('b');
    expect(lost()).toBeNull();
    await show('a');
    expect(lost()).toBeNull();
  });
});

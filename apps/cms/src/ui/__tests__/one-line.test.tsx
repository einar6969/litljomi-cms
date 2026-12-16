// @vitest-environment jsdom
// The one-line field that wraps: an entry's title, and a line of a list.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { OneLine } from '../OneLine';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('takes no line break: Enter types none, except to end a composed character, and a pasted one is a space', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  document.body.append(container);
  const [onChange, onKeyDown] = [vi.fn(), vi.fn()];
  await act(async () => root.render(<OneLine value="" onChange={onChange} onKeyDown={onKeyDown} className="x" />));
  const box = container.querySelector('textarea')!;
  expect(box.className).toBe('one-line x');
  const enter = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
    act(() => void box.dispatchEvent(event));
    return event.defaultPrevented;
  };
  expect(enter({})).toBe(true);
  expect(enter({ isComposing: true })).toBe(false);
  expect(onKeyDown).toHaveBeenCalledTimes(2);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'Torg\r\nog garðar');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(onChange).toHaveBeenCalledWith('Torg og garðar');
  await act(async () => root.unmount());
  container.remove();
});

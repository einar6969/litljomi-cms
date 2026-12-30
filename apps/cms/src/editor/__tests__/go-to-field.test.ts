// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { goToField } from '../form/go-to-field';

afterEach(() => (document.body.innerHTML = ''));

it('leads to the control that holds the value, past what stands before it: a note at the label, a handle, a toolbar', () => {
  document.body.innerHTML = `<div data-field="images">
    <span class="lab-end"><button id="note"></button></span>
    <button id="grip" data-handle></button>
    <div role="toolbar"><button id="bold"></button></div>
    <button id="choose"></button>
  </div>`;
  goToField({ key: 'images' });
  expect(document.activeElement?.id).toBe('choose');
});

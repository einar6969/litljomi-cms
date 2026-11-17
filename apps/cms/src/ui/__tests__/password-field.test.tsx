// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { PasswordField } from '../PasswordField';

// React's act() warns unless the environment says it is a test.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
});

async function render(): Promise<void> {
  const mounted = createRoot(document.body.appendChild(document.createElement('div')));
  root = mounted;
  await act(async () =>
    mounted.render(
      <form>
        <PasswordField id="pw" name="pw" label="Lykilorð" autoComplete="new-password" help="Hjálp" />
      </form>,
    ),
  );
}

const input = () => document.getElementById('pw') as HTMLInputElement;
const eye = () => document.querySelector('button') as HTMLButtonElement;
const press = () => act(async () => eye().click());

describe('<PasswordField />', () => {
  it('hides what is typed until "Sýna lykilorð" is pressed, and hides it again on the next press', async () => {
    await render();
    expect(input().type).toBe('password');
    expect(eye().getAttribute('aria-pressed')).toBe('false');
    input().value = 'leyndarmál';
    await press();
    expect(input().type).toBe('text');
    expect(eye().getAttribute('aria-pressed')).toBe('true');
    // The same field with the same value: only its type changed.
    expect(input().value).toBe('leyndarmál');
    expect(input().autocomplete).toBe('new-password');
    await press();
    expect(input().type).toBe('password');
  });

  it('is a toggle with one name, outside the label, that never submits the form', async () => {
    await render();
    expect(eye().type).toBe('button');
    expect(eye().getAttribute('aria-label')).toBe(t.password.show);
    expect(eye().getAttribute('aria-controls')).toBe('pw');
    expect(eye().closest('label')).toBeNull();
    expect(input().closest('label')?.textContent).toBe('Lykilorð');
    expect(input().getAttribute('aria-describedby')).toBe('pw-help');
  });

  it('hides the field again when the form is emptied', async () => {
    await render();
    await press();
    expect(input().type).toBe('text');
    await act(async () => input().form!.reset());
    expect(input().type).toBe('password');
  });

  it('hides the field again when the form is submitted, and keeps what was typed', async () => {
    await render();
    input().value = 'leyndarmál';
    await press();
    expect(input().type).toBe('text');
    await act(async () => {
      input().form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(input().type).toBe('password');
    expect(eye().getAttribute('aria-pressed')).toBe('false');
    expect(input().value).toBe('leyndarmál');
  });

  it('keeps a shown password out of spelling and capitalisation help', async () => {
    await render();
    expect(input().getAttribute('spellcheck')).toBe('false');
    expect(input().getAttribute('autocapitalize')).toBe('none');
  });
});

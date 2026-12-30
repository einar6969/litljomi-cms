// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { markedText } from '@litljomi/cms-sdk/src/marks.ts';
import { useLostPaste } from '../LostText';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Pastes into an input that holds „ab“, between the letters; whether the browser's own paste was stopped, and what the input then holds. */
async function paste(text: string, limit: number | undefined) {
  let lost: string | null = null;
  function Field() {
    const [value, setValue] = useState('ab');
    const hook = useLostPaste(limit);
    lost = hook.lost;
    return <input value={value} onChange={(e) => setValue(e.target.value)} onPaste={hook.taking(setValue)} />;
  }
  const host = document.body.appendChild(document.createElement('div'));
  await act(async () => createRoot(host).render(<Field />));
  const input = host.querySelector('input')!;
  input.setSelectionRange(1, 1);
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => text } });
  await act(async () => { input.dispatchEvent(event); });
  return { stopped: event.defaultPrevented, value: input.value, lost };
}

it('a sentence copied from a preview leaves its marks behind, with a limit or without one', async () => {
  const copied = markedText('Hús', 'title');
  expect(await paste(copied, undefined)).toEqual({ stopped: true, value: 'aHúsb', lost: null });
  expect(await paste(copied, 100)).toEqual({ stopped: true, value: 'aHúsb', lost: null });
  // The marks take no room of the limit either.
  expect(await paste(copied, 5)).toEqual({ stopped: true, value: 'aHúsb', lost: null });
  expect(await paste(copied, 4)).toEqual({ stopped: true, value: 'aHúb', lost: 's' });
});

it('any other paste that fits is the browser\'s own', async () => {
  expect(await paste('Hús', undefined)).toMatchObject({ stopped: false });
  expect(await paste('Hús', 100)).toMatchObject({ stopped: false });
});

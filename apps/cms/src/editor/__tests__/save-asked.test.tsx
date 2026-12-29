// @vitest-environment jsdom
// WR-14: ⌘S asks for a save. „Vistað“ then stands out for a moment and is announced, only once the
// save has landed, and never when it did not.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { AutosaveState } from '../autosave';
import { CONFIRM_MS, SaveLine } from '../form/SaveLine';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const show = (state: AutosaveState, pending: boolean, asked: number) => act(async () => root.render(<SaveLine state={state} pending={pending} asked={asked} />));
const pause = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const line = () => container.querySelector<HTMLElement>('.save')!;
const spoken = () => line().querySelector('span')!;
const lit = () => line().hasAttribute('data-asked');

describe('the save line after ⌘S', () => {
  it('with everything saved, says „Vistað“ in the status at once, lit for a moment, then rests as before', async () => {
    await show('idle', false, 0);
    expect(line().getAttribute('role')).toBe('status');
    expect(spoken().textContent).toBe('');
    expect(lit()).toBe(false);
    await show('idle', false, 1);
    // Text in the live region, where at rest there is none: a screen reader hears it.
    expect(spoken().textContent).toBe(t.editor.saved);
    expect(lit()).toBe(true);
    expect(line().hasAttribute('data-rest')).toBe(false);
    await pause(CONFIRM_MS - 1);
    expect(lit()).toBe(true);
    await pause(1);
    expect(lit()).toBe(false);
    expect(spoken().textContent).toBe('');
    expect(line().getAttribute('data-word')).toBe(t.editor.saved);
    expect(line().hasAttribute('data-rest')).toBe(true);
  });

  it('while the save is on its way, says „Vistar…“ and lights „Vistað“ only when it has landed', async () => {
    await show('idle', true, 0);
    await show('saving', true, 1);
    expect(spoken().textContent).toBe(t.editor.saving);
    expect(lit()).toBe(false);
    await pause(CONFIRM_MS * 2);
    expect(lit()).toBe(false);
    await show('saved', false, 1);
    expect(spoken().textContent).toBe(t.editor.saved);
    expect(lit()).toBe(true);
    await pause(CONFIRM_MS);
    expect(lit()).toBe(false);
    // The state's own word stays.
    expect(spoken().textContent).toBe(t.editor.saved);
  });

  it('asked again while „Vistað“ already stands, the word is written anew, so it is announced again, and only then', async () => {
    await show('saved', false, 0);
    const before = spoken();
    await show('saved', false, 1);
    const first = spoken();
    expect(first).not.toBe(before);
    expect(first.textContent).toBe(t.editor.saved);
    await pause(500);
    await show('saved', false, 2);
    const second = spoken();
    expect(second).not.toBe(first);
    expect(lit()).toBe(true);
    // The moment starts again with the second ask, and its end writes nothing anew.
    await pause(CONFIRM_MS - 1);
    expect(lit()).toBe(true);
    await pause(1);
    expect(lit()).toBe(false);
    expect(spoken()).toBe(second);
  });

  it.each(['error', 'signed_out', 'conflict'] as const)('never says saved when the save did not land (%s), then or later', async (state) => {
    await show('idle', true, 0);
    await show('saving', true, 1);
    await show(state, true, 1);
    expect(spoken().textContent).toBe(t.editor.notSaved);
    expect(lit()).toBe(false);
    expect(line().hasAttribute('role')).toBe(false);
    // A later save that lands by itself is not the answer to that ask.
    await show('saving', true, 1);
    await show('saved', false, 1);
    expect(lit()).toBe(false);
  });

  it('says nothing for a restored copy, which waits for the editor\'s choice', async () => {
    await show('restored', true, 0);
    await show('restored', true, 1);
    expect(spoken().textContent).toBe('');
    expect(lit()).toBe(false);
    expect(line().getAttribute('data-word')).toBe(t.editor.notSaved);
  });

  it('stops standing out as soon as something is typed again', async () => {
    await show('saved', false, 0);
    await show('saved', false, 1);
    expect(lit()).toBe(true);
    await show('idle', true, 1);
    expect(lit()).toBe(false);
    expect(spoken().textContent).toBe('');
    expect(line().getAttribute('data-word')).toBe(t.editor.saving);
  });
});

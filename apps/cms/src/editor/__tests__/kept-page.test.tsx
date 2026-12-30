// @vitest-environment jsdom
// The start page and the lists after „back“ (decision 117): the same drawing mounted again is a page Next kept,
// which is read again; an ordinary visit is not.
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
const { KeptPage } = await import('../KeptPage');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
const show = async (stamp: string | null) => {
  await act(async () => root.render(<StrictMode>{stamp === null ? null : <KeptPage stamp={stamp} />}</StrictMode>));
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 5))));
};

beforeEach(() => {
  refresh.mockClear();
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => act(() => root.unmount()));

describe('KeptPage', () => {
  it('asks nothing on a first visit, nor when the page is drawn anew', async () => {
    await show('a');
    await show('b');
    await show(null);
    await show('c');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('reads the page again when a drawing is mounted again, once, and not for what that brings', async () => {
    await show('d');
    await show(null);
    await show('d');
    expect(refresh).toHaveBeenCalledTimes(1);
    await show('e');
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

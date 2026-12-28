// @vitest-environment jsdom
// usePolled (stage 6): the reads of a state on its way to the site, on the publish panel's schedule.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAILURE_BACKOFF_MS, FAST_FROM_MS } from '../publish/poll-schedule';
import { LATE_POLL_MS, usePolled, type PollPace } from '../media/use-polled';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let visibility: DocumentVisibilityState = 'visible';
beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const later = async (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const shown = () => container.textContent;
type Props = { read: () => Promise<string>; run?: number; initial?: string; pace?: (v: string) => PollPace; keyed?: string };
function Probe({ read, run = 0, initial = 'start', pace = (v) => (v === 'done' ? false : 'soon'), keyed = '' }: Props) {
  const { value, failed } = usePolled(read, { run, initial, pace, key: keyed });
  return (
    <span>
      {value}
      {failed ? '!' : ''}
    </span>
  );
}
const render = (props: Props) => act(async () => root.render(<Probe {...props} />));

describe('usePolled', () => {
  it('reads at once when the page opens on a state that waits, and stops when it no longer does', async () => {
    const read = vi.fn().mockResolvedValueOnce('pending').mockResolvedValue('done');
    await render({ read });
    await later(0);
    expect(shown()).toBe('pending');
    await later(2_000);
    expect(shown()).toBe('done');
    await later(60_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads nothing on opening a state that does not wait; after a save, first once the publish panel would', async () => {
    const read = vi.fn().mockResolvedValue('done');
    await render({ read, initial: 'done' });
    await later(10_000);
    expect(read).not.toHaveBeenCalled();
    await render({ read, initial: 'done', run: 1 });
    await later(FAST_FROM_MS - 100);
    expect(read).not.toHaveBeenCalled();
    await later(200);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('reads seldom while late', async () => {
    const read = vi.fn().mockResolvedValue('late');
    await render({ read, pace: (v) => (v === 'late' ? 'seldom' : 'soon') });
    await later(0);
    expect(read).toHaveBeenCalledTimes(1);
    await later(LATE_POLL_MS - 100);
    expect(read).toHaveBeenCalledTimes(1);
    await later(200);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('parks while the tab is hidden and reads as soon as it is shown', async () => {
    const read = vi.fn().mockResolvedValue('pending');
    visibility = 'hidden';
    await render({ read });
    await later(30_000);
    expect(read).not.toHaveBeenCalled();
    visibility = 'visible';
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await later(0);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('backs off after failed reads, keeps the last value and says it failed', async () => {
    const read = vi.fn().mockRejectedValue(new Error('down'));
    await render({ read, initial: 'pending' });
    await later(0);
    expect(shown()).toBe('pending!');
    await later(FAILURE_BACKOFF_MS[0] - 100);
    expect(read).toHaveBeenCalledTimes(1);
    await later(200);
    expect(read).toHaveBeenCalledTimes(2);
    await later(FAILURE_BACKOFF_MS[1] - 300);
    expect(read).toHaveBeenCalledTimes(2);
    read.mockResolvedValue('done');
    await later(200);
    expect(shown()).toBe('done');
  });

  it('applies nothing a replaced run reads, nor anything after the page is gone', async () => {
    let resolve: (v: string) => void = () => {};
    const slow = vi.fn(() => new Promise<string>((r) => (resolve = r)));
    await render({ read: slow });
    await later(0);
    expect(slow).toHaveBeenCalledTimes(1);
    // A save starts a new run while the first read is still out.
    const fresh = vi.fn().mockResolvedValue('newer');
    await render({ read: fresh, run: 1 });
    await act(async () => resolve('older'));
    expect(shown()).toBe('start');
    await later(FAST_FROM_MS + 10);
    expect(shown()).toBe('newer');

    const gone = vi.fn(() => new Promise<string>((r) => (resolve = r)));
    await render({ read: gone, run: 2 });
    await later(FAST_FROM_MS + 10);
    await act(async () => root.unmount());
    await act(async () => resolve('after'));
    root = createRoot(container);
    expect(gone).toHaveBeenCalledTimes(1);
    await later(60_000);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it('takes over a new initial value (the server read again) and decides afresh; a new key resets it', async () => {
    const answers: ((v: string) => void)[] = [];
    const read = vi.fn(() => new Promise<string>((r) => answers.push(r)));
    await render({ read, initial: 'done' });
    expect(read).not.toHaveBeenCalled();
    await render({ read, initial: 'pending-from-server' });
    expect(shown()).toBe('pending-from-server');
    // Waiting, so it is read at once.
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => answers[0]!('done'));
    expect(shown()).toBe('done');
    await render({ read, initial: 'pending-from-server', keyed: 'other' });
    expect(shown()).toBe('pending-from-server');
    expect(read).toHaveBeenCalledTimes(2);
  });
});

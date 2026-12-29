// @vitest-environment jsdom
import { act, createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutosaveController, PUBLISH_HOLD_MS, RESUME_POLL_MS, useAutosave } from '../autosave';
import { getModule } from '@/modules/registry';
import { digestOf } from '../form/conflict';
import { LEFT_WAIT_MS, leftStore, type LeftSaid, type LeftStore, type LeftUnsaved } from '../left-unsaved';
import type { UnsavedCopy, UnsavedStore } from '../unsaved';

type Save = Parameters<typeof useAutosave>[0]['save'];
type Result = Awaited<ReturnType<Save>>;

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const DEBOUNCE = 1500;

/** A save that answers with the queued results, one per call. */
const saveAnswering = (...results: Result[]) => {
  const queue = [...results];
  return vi.fn<Save>(async () => queue.shift() ?? { ok: false, code: 'error' });
};
const controllerFor = (save: Save, extra: Partial<ConstructorParameters<typeof AutosaveController>[0]> = {}) =>
  new AutosaveController({ entryId: ENTRY, initialVersion: 3, save, ...extra });
const pause = (ms = DEBOUNCE) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the autosave controller', () => {
  it('saves once per debounce window, with the latest data and the current version', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ title: 'B' });
    await pause(1000);
    c.schedule({ title: 'Br' });
    await pause(1000);
    c.schedule({ title: 'Brauð' });
    await pause(1499);
    expect(save).not.toHaveBeenCalled();
    await pause(1);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'Brauð' });
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
  });

  it('goes through saving and ends in saved; typing again makes it idle', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>(() => new Promise<Result>((resolve) => (finish = resolve)));
    const c = controllerFor(save);
    c.schedule({ a: 1 });
    await pause();
    expect(c.getSnapshot().state).toBe('saving');
    finish({ ok: true, version: 4 });
    await pause(0);
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
    c.schedule({ a: 2 });
    expect(c.getSnapshot().state).toBe('idle');
  });

  it('sends an edit made during a save afterwards, with the version the save returned', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>().mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    save.mockResolvedValueOnce({ ok: true, version: 5 });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    c.schedule({ n: 2 });
    await pause(); // the second window ends while the first save is still in flight
    expect(save).toHaveBeenCalledTimes(1);
    finish({ ok: true, version: 4 });
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 4, { n: 2 });
    expect(c.getSnapshot()).toEqual({ version: 5, state: 'saved' });
  });

  it('a conflict sets state conflict, keeps the version and sends nothing more, even after more edits', async () => {
    const save = saveAnswering({ ok: false, code: 'version_conflict' });
    const c = controllerFor(save);
    c.schedule({ title: 'Mitt' });
    await pause();
    expect(c.getSnapshot()).toEqual({ version: 3, state: 'conflict' });
    c.schedule({ title: 'Mitt, lengra' });
    c.retry();
    await pause();
    expect(save).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().state).toBe('conflict');
  });

  it('review focus 1: an auth answer sets signed_out and the data is sent again on retry, unchanged', async () => {
    const save = saveAnswering({ ok: false, code: 'auth' }, { ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ title: 'Ekki glatað' });
    await pause();
    expect(c.getSnapshot()).toEqual({ version: 3, state: 'signed_out' });
    c.retry();
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 3, { title: 'Ekki glatað' });
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
  });

  it('an edit after signed_out is tried again by itself', async () => {
    const save = saveAnswering({ ok: false, code: 'auth' }, { ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ a: 1 });
    await pause();
    c.schedule({ a: 2 });
    await pause();
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 3, { a: 2 });
    expect(c.getSnapshot().state).toBe('saved');
  });

  it('a save that throws is an error, or signed_out when the session is gone', async () => {
    const throwing = vi.fn<Save>().mockRejectedValue(new Error('Failed to fetch'));
    const a = controllerFor(throwing, { sessionIsValid: async () => true });
    a.schedule({ a: 1 });
    await pause();
    expect(a.getSnapshot().state).toBe('error');

    const b = controllerFor(throwing, { sessionIsValid: async () => false });
    b.schedule({ a: 1 });
    await pause();
    expect(b.getSnapshot().state).toBe('signed_out');
  });

  it('invalid data and a generic failure are an error and keep the data for the next try', async () => {
    const save = saveAnswering({ ok: false, code: 'invalid', issues: [] }, { ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ a: 1 });
    await pause();
    expect(c.getSnapshot().state).toBe('error');
    c.retry();
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 3, { a: 1 });
  });

  it('sends edits still waiting when the form unmounts', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ a: 1 });
    c.dispose();
    await pause(0);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { a: 1 });
  });
});

describe('saving before a publish request (2026-12-11)', () => {
  /** A save that answers only when the test says so. */
  const deferredSave = () => {
    const finishes: ((r: Result) => void)[] = [];
    const save = vi.fn<Save>(() => new Promise<Result>((resolve) => finishes.push(resolve)));
    return { save, finish: (r: Result) => finishes.shift()!(r) };
  };

  it('with nothing pending, answers the current version at once and sends nothing', async () => {
    const save = saveAnswering();
    const c = controllerFor(save);
    expect(await c.prepareToPublish()).toMatchObject({ ok: true, version: 3 });
    expect(save).not.toHaveBeenCalled();
  });

  it('saves an edit still waiting for the debounce now, and answers the version it returned', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ title: 'typed' });
    const prepared = await c.prepareToPublish();
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'typed' });
    expect(prepared).toMatchObject({ ok: true, version: 4 });
    await pause(); // the debounce it replaced sends nothing more
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('waits for a save in flight and answers its version', async () => {
    const { save, finish } = deferredSave();
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    const prepared = c.prepareToPublish();
    finish({ ok: true, version: 4 });
    expect(await prepared).toMatchObject({ ok: true, version: 4 });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a save in flight with an edit after it: both saved before answering, the last version answered', async () => {
    const { save, finish } = deferredSave();
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    c.schedule({ n: 2 }); // waits behind the save in flight
    const prepared = c.prepareToPublish();
    finish({ ok: true, version: 4 });
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 4, { n: 2 });
    finish({ ok: true, version: 5 });
    expect(await prepared).toMatchObject({ ok: true, version: 5 });
  });

  it('a save in flight with an edit waiting behind it: the click\'s document is saved and published, a later edit is not', async () => {
    const { save, finish } = deferredSave();
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    c.schedule({ n: 2 }); // before the click, waiting behind the save in flight
    const prepared = c.prepareToPublish();
    c.schedule({ n: 3 }); // after the click
    finish({ ok: true, version: 4 });
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 4, { n: 2 });
    finish({ ok: true, version: 5 });
    const result = await prepared;
    expect(result).toMatchObject({ ok: true, version: 5 });
    expect(c.pendingData()).toEqual({ n: 3 }); // held, not published
    await pause(DEBOUNCE * 2);
    expect(save).toHaveBeenCalledTimes(2);
    if (!result.ok) throw new Error('unreachable');
    result.release();
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(3, ENTRY, 5, { n: 3 });
  });

  it('edits made while it saves, and after it answers, are held until release, then saved', async () => {
    const { save, finish } = deferredSave();
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    const prepared = c.prepareToPublish();
    c.schedule({ n: 2 }); // typed during the save the click started
    finish({ ok: true, version: 4 });
    const result = await prepared;
    expect(result).toMatchObject({ ok: true, version: 4 });
    c.schedule({ n: 3 });
    await pause(DEBOUNCE * 4);
    expect(save).toHaveBeenCalledTimes(1); // held: the request carries version 4
    expect(c.pendingData()).toEqual({ n: 3 });
    if (!result.ok) throw new Error('unreachable');
    result.release();
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 4, { n: 3 });
    finish({ ok: true, version: 5 });
    await pause(0);
    expect(c.getSnapshot()).toEqual({ version: 5, state: 'saved' });
  });

  it('the hold ends by itself after PUBLISH_HOLD_MS', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    expect(await c.prepareToPublish()).toMatchObject({ ok: true, version: 3 });
    c.schedule({ late: true });
    await pause(PUBLISH_HOLD_MS - 1);
    expect(save).not.toHaveBeenCalled();
    await pause(1);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { late: true });
  });

  it.each([
    ['an error', { ok: false, code: 'error' } as Result, 'error'],
    ['a conflict', { ok: false, code: 'version_conflict' } as Result, 'conflict'],
    ['a lost session', { ok: false, code: 'auth' } as Result, 'signed_out'],
  ])('a save that ends in %s refuses, and holds nothing back', async (_, answer, state) => {
    const save = saveAnswering(answer, { ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    expect(await c.prepareToPublish()).toEqual({ ok: false });
    expect(c.getSnapshot().state).toBe(state);
    expect(c.pendingData()).toEqual({ n: 1 });
    if (state === 'error') {
      c.schedule({ n: 2 }); // not held: tried again after the debounce as before
      await pause();
      expect(save).toHaveBeenNthCalledWith(2, ENTRY, 3, { n: 2 });
    }
  });

  it('refuses at once in a conflict, saving nothing', async () => {
    const save = saveAnswering({ ok: false, code: 'version_conflict' });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    expect(c.getSnapshot().state).toBe('conflict');
    expect(await c.prepareToPublish()).toEqual({ ok: false });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a second prepare replaces the first; the first one\'s release no longer frees the second\'s hold', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    const first = await c.prepareToPublish();
    const second = await c.prepareToPublish();
    c.schedule({ n: 1 });
    if (!first.ok || !second.ok) throw new Error('unreachable');
    first.release();
    await pause(DEBOUNCE);
    expect(save).not.toHaveBeenCalled();
    second.release();
    await pause(0);
    expect(save).toHaveBeenCalledOnce();
  });

  it('sign-out while it saves refuses, and nothing is held or saved afterwards', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>(() => new Promise<Result>((resolve) => (finish = resolve)));
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    const prepared = c.prepareToPublish();
    c.close();
    finish({ ok: true, version: 4 });
    expect(await prepared).toEqual({ ok: false });
    c.schedule({ n: 2 });
    await pause(PUBLISH_HOLD_MS);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('unmounting while it saves refuses, and the edits are sent once, now', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>().mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    save.mockResolvedValueOnce({ ok: true, version: 5 });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    const prepared = c.prepareToPublish();
    c.schedule({ n: 2 }); // held
    c.dispose();
    finish({ ok: true, version: 4 });
    expect(await prepared).toEqual({ ok: false });
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 4, { n: 2 });
  });

  it('a save that throws while it prepares releases the hold, so later edits are not held', async () => {
    const save = vi.fn<Save>().mockRejectedValueOnce(new Error('network')).mockResolvedValue({ ok: true, version: 4 });
    const c = controllerFor(save, { sessionIsValid: async () => { throw new Error('session check'); } });
    c.schedule({ n: 1 });
    await c.prepareToPublish().catch(() => undefined);
    c.retry();
    await pause(0);
    expect(save).toHaveBeenLastCalledWith(ENTRY, 3, { n: 1 });
  });

  it('if the hold ends during its own slow save, it refuses, and edits typed meanwhile are saved after that save', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>().mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    save.mockResolvedValueOnce({ ok: true, version: 5 });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    const prepared = c.prepareToPublish();
    c.schedule({ n: 2 }); // held
    await pause(PUBLISH_HOLD_MS); // the hold ends while the save is in flight
    finish({ ok: true, version: 4 });
    expect(await prepared).toEqual({ ok: false });
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 4, { n: 2 });
  });

  it('a save in flight at the click that fails is tried once more; a second failure refuses', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>().mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    save.mockResolvedValueOnce({ ok: false, code: 'error' });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    const prepared = c.prepareToPublish();
    finish({ ok: false, code: 'error' });
    expect(await prepared).toEqual({ ok: false });
    expect(save).toHaveBeenCalledTimes(2);
    expect(c.getSnapshot().state).toBe('error');
  });

  it('held edits are sent when the form unmounts', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    await c.prepareToPublish();
    c.schedule({ leaving: true });
    c.dispose();
    await pause(0);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { leaving: true });
  });
});

describe('conflict resolution (M2-11)', () => {
  type Load = NonNullable<ConstructorParameters<typeof AutosaveController>[0]['loadLatest']>;
  const THEIRS = { version: 6, data: { title: 'Þeirra' } };
  const loadAnswering = (...results: Awaited<ReturnType<Load>>[]) => {
    const queue = [...results];
    return vi.fn<Load>(async () => queue.shift() ?? { ok: false, code: 'error' });
  };

  const inConflict = async (load: Load, ...after: Result[]) => {
    const save = saveAnswering({ ok: false, code: 'version_conflict' }, ...after);
    const c = controllerFor(save, { loadLatest: load });
    c.schedule({ title: 'Mitt' });
    await pause();
    return { c, save };
  };

  it('a conflict loads the newer version and holds it next to the pending data', async () => {
    const load = loadAnswering({ ok: true, ...THEIRS });
    const { c } = await inConflict(load);
    expect(load).toHaveBeenCalledExactlyOnceWith(ENTRY);
    expect(c.getSnapshot()).toEqual({ version: 3, state: 'conflict', theirs: { status: 'ready', ...THEIRS } });
    expect(c.pendingData()).toEqual({ title: 'Mitt' });
  });

  it('shows loading while the newer version is read', async () => {
    let finish!: (r: Awaited<ReturnType<Load>>) => void;
    const load = vi.fn<Load>(() => new Promise((resolve) => (finish = resolve)));
    const { c } = await inConflict(load);
    expect(c.getSnapshot().theirs).toEqual({ status: 'loading' });
    finish({ ok: true, ...THEIRS });
    await pause(0);
    expect(c.getSnapshot().theirs).toEqual({ status: 'ready', ...THEIRS });
  });

  it('"keep mine" saves the latest local data at the newer version and clears the conflict', async () => {
    const load = loadAnswering({ ok: true, ...THEIRS });
    const { c, save } = await inConflict(load, { ok: true, version: 7 });
    c.schedule({ title: 'Mitt, lengra' }); // edits during the conflict are kept, not sent
    await pause();
    expect(save).toHaveBeenCalledTimes(1);
    c.keepMine();
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 6, { title: 'Mitt, lengra' }, true);
    expect(c.getSnapshot()).toEqual({ version: 7, state: 'saved', theirs: undefined });
  });

  it('"keep mine" that meets a yet newer version is a new conflict with that version', async () => {
    const load = loadAnswering({ ok: true, ...THEIRS }, { ok: true, version: 8, data: { title: 'Þriðja' } });
    const { c, save } = await inConflict(load, { ok: false, code: 'version_conflict' });
    c.keepMine();
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 6, { title: 'Mitt' }, true);
    expect(c.getSnapshot()).toEqual({ version: 6, state: 'conflict', theirs: { status: 'ready', version: 8, data: { title: 'Þriðja' } } });
  });

  it('WR-16: "keep mine" says it goes over their version until a save lands: also after a failed save, and after more edits', async () => {
    const save = saveAnswering({ ok: false, code: 'version_conflict' }, { ok: false, code: 'error' }, { ok: true, version: 6 }, { ok: true, version: 7 });
    const c = controllerFor(save, { loadLatest: async () => ({ ok: true, version: 5, data: { title: 'Þeirra' } }) });
    c.schedule({ title: 'Mitt' });
    await pause();
    c.keepMine();
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 5, { title: 'Mitt' }, true);
    c.schedule({ title: 'Mitt, lengra' });
    await pause();
    expect(save).toHaveBeenNthCalledWith(3, ENTRY, 5, { title: 'Mitt, lengra' }, true);
    c.schedule({ title: 'Næsta' });
    await pause();
    expect(save).toHaveBeenNthCalledWith(4, ENTRY, 6, { title: 'Næsta' });
  });

  it('WR-16: "keep mine" whose save failed is still over their version after a reload', async () => {
    const copies = new Map<string, UnsavedCopy>();
    const store: UnsavedStore = { read: (id) => copies.get(id) ?? null, write: (id, copy) => void copies.set(id, copy), clear: (id) => void copies.delete(id) };
    const before = controllerFor(saveAnswering({ ok: false, code: 'version_conflict' }, { ok: false, code: 'error' }), {
      store,
      loadLatest: async () => ({ ok: true, version: 5, data: { title: 'Þeirra' } }),
    });
    before.schedule({ title: 'Mitt' });
    await pause();
    before.keepMine();
    await pause(0);
    expect(copies.get(ENTRY)).toEqual({ version: 5, data: { title: 'Mitt' }, over: true });

    const save = saveAnswering({ ok: true, version: 6 });
    const after = controllerFor(save, { store, initialVersion: 5 });
    after.start();
    after.saveRestored();
    await pause(0);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 5, { title: 'Mitt' }, true);
    expect(copies.size).toBe(0);
  });

  it('WR-16: a choice given up is over nothing: "reload theirs" after a second conflict, and a dropped copy', async () => {
    const save = saveAnswering({ ok: false, code: 'version_conflict' }, { ok: false, code: 'version_conflict' }, { ok: true, version: 6 });
    const c = controllerFor(save, { loadLatest: async () => ({ ok: true, version: 5, data: { title: 'Þeirra' } }) });
    c.schedule({ title: 'Mitt' });
    await pause();
    c.keepMine();
    await pause(0);
    expect(c.takeTheirs()).toEqual({ title: 'Þeirra' });
    c.schedule({ title: 'Þeirra, breytt' });
    await pause();
    expect(save).toHaveBeenNthCalledWith(3, ENTRY, 5, { title: 'Þeirra, breytt' });

    const kept: UnsavedStore = { read: () => ({ version: 5, data: { title: 'Mitt' }, over: true }), write: () => undefined, clear: () => undefined };
    const again = saveAnswering({ ok: true, version: 6 });
    const dropped = controllerFor(again, { store: kept, initialVersion: 5 });
    dropped.start();
    dropped.discardRestored();
    dropped.schedule({ title: 'Nýtt' });
    await pause();
    expect(again).toHaveBeenCalledExactlyOnceWith(ENTRY, 5, { title: 'Nýtt' });
  });

  it('"reload theirs" returns their data, drops the pending data and continues from their version', async () => {
    const load = loadAnswering({ ok: true, ...THEIRS });
    const { c, save } = await inConflict(load, { ok: true, version: 7 });
    expect(c.takeTheirs()).toEqual(THEIRS.data);
    expect(c.getSnapshot()).toEqual({ version: 6, state: 'idle', theirs: undefined });
    expect(c.pendingData()).toBeNull();
    c.schedule({ title: 'Þeirra, breytt' });
    await pause();
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 6, { title: 'Þeirra, breytt' });
  });

  it('neither choice does anything before the newer version is loaded', async () => {
    const load = loadAnswering({ ok: false, code: 'error' });
    const { c, save } = await inConflict(load);
    expect(c.getSnapshot().theirs).toEqual({ status: 'failed' });
    expect(c.takeTheirs()).toBeNull();
    c.keepMine();
    await pause(0);
    expect(save).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().state).toBe('conflict');
    expect(c.pendingData()).toEqual({ title: 'Mitt' });
  });

  it('retry after a failed load reads the newer version again, and still saves nothing', async () => {
    const load = loadAnswering({ ok: false, code: 'error' }, { ok: true, ...THEIRS });
    const { c, save } = await inConflict(load);
    c.retry();
    await pause(0);
    expect(load).toHaveBeenCalledTimes(2);
    expect(c.getSnapshot().theirs).toEqual({ status: 'ready', ...THEIRS });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a load that throws is a failed load', async () => {
    const load = vi.fn<Load>().mockRejectedValue(new Error('Failed to fetch'));
    const { c } = await inConflict(load);
    expect(c.getSnapshot().theirs).toEqual({ status: 'failed' });
  });
});

describe('useAutosave', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  it('returns the version and state, and a schedule that saves after the debounce', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    let seen: ReturnType<typeof useAutosave> | undefined;
    const Probe = (): ReactElement => {
      seen = useAutosave({ entryId: ENTRY, initialVersion: 3, save });
      return createElement('p', null, `${seen.state} ${seen.version}`);
    };
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(createElement(Probe)));
    expect(host.textContent).toBe('idle 3');
    await act(async () => seen!.schedule({ title: 'x' }));
    await act(async () => {
      await pause();
    });
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'x' });
    expect(host.textContent).toBe('saved 4');
    await act(async () => root.unmount());
  });
});

describe('session expiry loses no work (M2-17)', () => {
  /** A store over a Map, so a test sees exactly what the controller kept. */
  const memoryStore = () => {
    const copies = new Map<string, UnsavedCopy>();
    const store: UnsavedStore = {
      read: (id) => copies.get(id) ?? null,
      write: (id, copy) => void copies.set(id, copy),
      clear: (id) => void copies.delete(id),
    };
    return { store, copies };
  };

  it('keeps the pending data in the tab while it waits, and removes it once saved', async () => {
    const { store, copies } = memoryStore();
    const c = controllerFor(saveAnswering({ ok: true, version: 4 }), { store });
    c.schedule({ title: 'Óvistað' });
    expect(copies.get(ENTRY)).toEqual({ version: 3, data: { title: 'Óvistað' } });
    await pause();
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
    expect(copies.has(ENTRY)).toBe(false);
  });

  it('edits held for a publish are in the tab at the acknowledged version: a reload restores them, a failed save after the hold keeps them', async () => {
    const { store, copies } = memoryStore();
    const c = controllerFor(saveAnswering({ ok: true, version: 4 }, { ok: false, code: 'error' }), { store });
    c.schedule({ n: 1 });
    const prepared = await c.prepareToPublish();
    expect(prepared).toMatchObject({ ok: true, version: 4 });
    c.schedule({ n: 2 }); // held
    expect(copies.get(ENTRY)).toEqual({ version: 4, data: { n: 2 } });

    // A reload while held: a new form on the same tab finds the copy and offers it.
    const reloaded = controllerFor(saveAnswering(), { store, initialVersion: 4 });
    reloaded.start();
    expect(reloaded.getSnapshot()).toMatchObject({ version: 4, state: 'restored' });
    expect(reloaded.pendingData()).toEqual({ n: 2 });

    // The hold ends (decided, or PUBLISH_HOLD_MS) and the network fails: the copy and the data stay.
    if (!prepared.ok) throw new Error('unreachable');
    prepared.release();
    await pause(0);
    expect(c.getSnapshot().state).toBe('error');
    expect(c.pendingData()).toEqual({ n: 2 });
    expect(copies.get(ENTRY)).toEqual({ version: 4, data: { n: 2 } });
  });

  it('after an expired-session answer keeps every later edit in the tab, at the version they were made on', async () => {
    const { store, copies } = memoryStore();
    const c = controllerFor(saveAnswering({ ok: false, code: 'auth' }, { ok: false, code: 'auth' }), { store });
    c.schedule({ title: 'A' });
    await pause();
    expect(c.getSnapshot().state).toBe('signed_out');
    c.schedule({ title: 'A', excerpt: 'B' });
    await pause();
    expect(c.getSnapshot().state).toBe('signed_out');
    expect(copies.get(ENTRY)).toEqual({ version: 3, data: { title: 'A', excerpt: 'B' } });
    expect(c.pendingData()).toEqual({ title: 'A', excerpt: 'B' });
  });

  it('an edit made during a save is kept at the version that save returned', async () => {
    const { store, copies } = memoryStore();
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>().mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    save.mockResolvedValueOnce({ ok: false, code: 'auth' });
    const c = controllerFor(save, { store });
    c.schedule({ n: 1 });
    await pause();
    c.schedule({ n: 2 });
    finish({ ok: true, version: 4 });
    await pause(0);
    expect(copies.get(ENTRY)).toEqual({ version: 4, data: { n: 2 } });
  });

  it('a conflict keeps the copy; "keep mine" moves it to the newer version; "reload theirs" removes it', async () => {
    const { store, copies } = memoryStore();
    const loadLatest = vi.fn(async () => ({ ok: true as const, version: 5, data: { title: 'Þeirra' } }));
    const a = controllerFor(saveAnswering({ ok: false, code: 'version_conflict' }, { ok: false, code: 'auth' }), { store, loadLatest });
    a.schedule({ title: 'Mitt' });
    await pause();
    expect(copies.get(ENTRY)).toEqual({ version: 3, data: { title: 'Mitt' } });
    a.keepMine();
    expect(copies.get(ENTRY)).toEqual({ version: 5, data: { title: 'Mitt' }, over: true });

    const b = controllerFor(saveAnswering({ ok: false, code: 'version_conflict' }), { store, loadLatest });
    b.schedule({ title: 'Mitt' });
    await pause();
    expect(b.takeTheirs()).toEqual({ title: 'Þeirra' });
    expect(copies.has(ENTRY)).toBe(false);
  });

  it('on start, restores the tab\'s copy into the form and saves nothing until the editor chooses to', async () => {
    const { store, copies } = memoryStore();
    copies.set(ENTRY, { version: 2, data: { title: 'Frá því áðan' } });
    const onRestore = vi.fn();
    const sessionIsValid = vi.fn(async () => true);
    const save = saveAnswering({ ok: true, version: 3 });
    const c = controllerFor(save, { store, onRestore, sessionIsValid });
    c.start();
    expect(onRestore).toHaveBeenCalledExactlyOnceWith({ title: 'Frá því áðan' });
    expect(c.getSnapshot()).toEqual({ version: 2, state: 'restored' });
    // Neither time, an edit, retry() nor resume() saves it.
    await pause(DEBOUNCE * 4);
    c.schedule({ title: 'Frá því áðan, breytt' });
    await pause();
    c.retry();
    await c.resume();
    await pause(0);
    expect(save).not.toHaveBeenCalled();
    expect(c.getSnapshot()).toEqual({ version: 2, state: 'restored' });
    expect(copies.get(ENTRY)).toEqual({ version: 2, data: { title: 'Frá því áðan, breytt' } });
    // The editor chooses to save it: at the version it was made on.
    c.saveRestored();
    await pause(0);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 2, { title: 'Frá því áðan, breytt' });
    expect(c.getSnapshot()).toEqual({ version: 3, state: 'saved' });
    expect(copies.has(ENTRY)).toBe(false);
    // A second start (React remounting in development) restores nothing more.
    c.start();
    await pause(0);
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a restored copy is not sent when the form unmounts before the editor chooses', async () => {
    const { store, copies } = memoryStore();
    copies.set(ENTRY, { version: 2, data: { title: 'Frá því áðan' } });
    const save = saveAnswering({ ok: true, version: 3 });
    const c = controllerFor(save, { store });
    c.start();
    c.schedule({ title: 'Frá því áðan, breytt' });
    c.dispose();
    await pause(DEBOUNCE * 2);
    expect(save).not.toHaveBeenCalled();
    expect(copies.get(ENTRY)).toEqual({ version: 2, data: { title: 'Frá því áðan, breytt' } });
  });

  it('dropping a restored copy removes it and goes back to the loaded version, saving nothing', async () => {
    const { store, copies } = memoryStore();
    copies.set(ENTRY, { version: 2, data: { title: 'Frá því áðan' } });
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save, { store });
    c.start();
    c.discardRestored();
    expect(c.getSnapshot()).toEqual({ version: 3, state: 'idle' });
    expect(c.pendingData()).toBeNull();
    expect(copies.has(ENTRY)).toBe(false);
    await pause(DEBOUNCE * 2);
    expect(save).not.toHaveBeenCalled();
    c.schedule({ title: 'Nýtt' });
    await pause();
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'Nýtt' });
  });

  it('a restored copy older than the draft, once saved, goes through the conflict flow, not over the newer draft', async () => {
    const { store, copies } = memoryStore();
    copies.set(ENTRY, { version: 2, data: { title: 'Gamalt' } });
    const loadLatest = vi.fn(async () => ({ ok: true as const, version: 3, data: { title: 'Nýrra' } }));
    const c = controllerFor(saveAnswering({ ok: false, code: 'version_conflict' }), { store, loadLatest });
    c.start();
    c.saveRestored();
    await pause(0);
    expect(c.getSnapshot()).toEqual({ version: 2, state: 'conflict', theirs: { status: 'ready', version: 3, data: { title: 'Nýrra' } } });
    expect(c.pendingData()).toEqual({ title: 'Gamalt' });
    expect(copies.get(ENTRY)).toEqual({ version: 2, data: { title: 'Gamalt' } });
  });

  it('close() (sign-out) removes the copy and the pending data; afterwards nothing is saved or stored', async () => {
    const { store, copies } = memoryStore();
    const sessionIsValid = vi.fn(async () => true);
    const save = saveAnswering({ ok: false, code: 'auth' }, { ok: true, version: 4 });
    const c = controllerFor(save, { store, sessionIsValid });
    c.schedule({ title: 'Óvistað' });
    await pause();
    expect(copies.has(ENTRY)).toBe(true);
    c.close();
    expect(copies.has(ENTRY)).toBe(false);
    expect(c.pendingData()).toBeNull();
    expect(c.getSnapshot().state).toBe('signed_out');
    c.schedule({ title: 'Eftir útskráningu' });
    c.retry();
    await c.resume();
    c.dispose();
    await pause(DEBOUNCE * 2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(copies.has(ENTRY)).toBe(false);
    expect(sessionIsValid).not.toHaveBeenCalled();
  });

  it('a save in flight at sign-out cannot re-create the copy, whatever it answers', async () => {
    for (const answer of [{ ok: true, version: 4 }, { ok: false, code: 'auth' }, { ok: false, code: 'error' }] as Result[]) {
      const { store, copies } = memoryStore();
      let finish!: (r: Result) => void;
      const save = vi.fn<Save>().mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
      const c = controllerFor(save, { store });
      c.schedule({ n: 1 });
      await pause();
      // An edit during the save: without close() the answer would keep it as the next copy.
      c.schedule({ n: 2 });
      c.close();
      finish(answer);
      await pause(DEBOUNCE * 2);
      expect(copies.has(ENTRY)).toBe(false);
      expect(save).toHaveBeenCalledTimes(1);
      expect(c.getSnapshot().state).toBe('signed_out');
    }
  });

  it('a restored copy is dropped by close() too, and saveRestored() then does nothing', async () => {
    const { store, copies } = memoryStore();
    copies.set(ENTRY, { version: 2, data: { title: 'Frá því áðan' } });
    const save = saveAnswering({ ok: true, version: 3 });
    const c = controllerFor(save, { store });
    c.start();
    c.close();
    c.saveRestored();
    await pause(0);
    expect(save).not.toHaveBeenCalled();
    expect(copies.has(ENTRY)).toBe(false);
  });

  it('resume() saves the pending data only once the session is valid again', async () => {
    let valid = false;
    const save = saveAnswering({ ok: false, code: 'auth' }, { ok: true, version: 4 });
    const c = controllerFor(save, { sessionIsValid: async () => valid });
    c.schedule({ title: 'Allt' });
    await pause();
    expect(c.getSnapshot().state).toBe('signed_out');
    await c.resume();
    await pause(0);
    expect(save).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().state).toBe('signed_out');
    valid = true;
    await c.resume();
    await pause(0);
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 3, { title: 'Allt' });
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
  });

  it('resume() does nothing unless signed out', async () => {
    const sessionIsValid = vi.fn(async () => true);
    const save = saveAnswering({ ok: false, code: 'error' });
    const c = controllerFor(save, { sessionIsValid });
    c.schedule({ a: 1 });
    await pause();
    expect(c.getSnapshot().state).toBe('error');
    await c.resume();
    expect(sessionIsValid).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('the hook checks again every few seconds and when the tab gets focus, while signed out only', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    let valid = false;
    const sessionIsValid = vi.fn(async () => valid);
    const save = saveAnswering({ ok: false, code: 'auth' }, { ok: true, version: 4 });
    let seen: ReturnType<typeof useAutosave> | undefined;
    const Probe = (): ReactElement => {
      seen = useAutosave({ entryId: ENTRY, initialVersion: 3, save, sessionIsValid });
      return createElement('p', null, seen.state);
    };
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(createElement(Probe)));
    await act(async () => seen!.schedule({ title: 'Allt' }));
    await act(async () => {
      await pause();
    });
    expect(host.textContent).toBe('signed_out');
    await act(async () => {
      await pause(RESUME_POLL_MS);
    });
    expect(sessionIsValid).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);

    valid = true;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await pause(0);
    });
    expect(save).toHaveBeenNthCalledWith(2, ENTRY, 3, { title: 'Allt' });
    expect(host.textContent).toBe('saved');
    // Saved: no more checks.
    await act(async () => {
      await pause(RESUME_POLL_MS * 3);
    });
    expect(sessionIsValid).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
  });
});

describe('settle(): before the editor goes to another form of the workspace', () => {
  it('saves what waits at once and answers that everything is saved', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ a: 1 });
    await expect(c.settle()).resolves.toBe(true);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { a: 1 });
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
    // Nothing waits: nothing is sent, then or later.
    await expect(c.settle()).resolves.toBe(true);
    await pause();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('waits for the save in flight and sends the edit made during it', async () => {
    const finish: ((r: Result) => void)[] = [];
    const save = vi.fn<Save>(() => new Promise<Result>((resolve) => finish.push(resolve)));
    const c = controllerFor(save);
    c.schedule({ a: 1 });
    await pause();
    c.schedule({ a: 2 });
    const settled = c.settle();
    finish[0]!({ ok: true, version: 4 });
    await pause(0);
    finish[1]!({ ok: true, version: 5 });
    await expect(settled).resolves.toBe(true);
    expect(save.mock.calls.map((call) => call.slice(1))).toEqual([[3, { a: 1 }], [4, { a: 2 }]]);
  });

  it.each([
    ['error', 'error'],
    ['auth', 'signed_out'],
    ['version_conflict', 'conflict'],
  ] as const)('answers false when the save ends in %s, and keeps the changes', async (code, state) => {
    const c = controllerFor(saveAnswering({ ok: false, code }));
    c.schedule({ a: 1 });
    await expect(c.settle()).resolves.toBe(false);
    expect(c.getSnapshot().state).toBe(state);
    expect(c.pendingData()).toEqual({ a: 1 });
  });

  it('never sends an edit held for a publish request: it waits for the hold to end', async () => {
    const save = saveAnswering({ ok: true, version: 4 }, { ok: true, version: 5 });
    const c = controllerFor(save);
    c.schedule({ a: 1 });
    const prepared = await c.prepareToPublish();
    if (!prepared.ok) throw new Error('not prepared');
    c.schedule({ a: 2 });
    let answer: boolean | undefined;
    void c.settle().then((saved) => (answer = saved));
    await pause(5000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(answer).toBeUndefined();
    prepared.release();
    await pause(0);
    expect(answer).toBe(true);
    expect(save).toHaveBeenLastCalledWith(ENTRY, 4, { a: 2 });
  });
});

// WR-13, first half: the last sentence before a laptop closes is sent, not left to the debounce.
describe('the tab is hidden or left (WR-13)', () => {
  it('flushNow() sends what waits for the debounce at once, and the debounce then sends nothing more', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ title: 'Síðasta setningin' });
    await pause(200);
    expect(save).not.toHaveBeenCalled();
    c.flushNow();
    await pause(0);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'Síðasta setningin' });
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
    await pause(DEBOUNCE * 2);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('flushNow() sends nothing when nothing waits', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    c.flushNow();
    await pause(0);
    c.schedule({ a: 1 });
    await pause();
    c.flushNow();
    await pause(DEBOUNCE);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('flushNow() starts no second save while one is in flight: the edit goes after it, with the version it returned', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>().mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    save.mockResolvedValueOnce({ ok: true, version: 5 });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    c.schedule({ n: 2 });
    c.flushNow();
    c.flushNow();
    await pause(0);
    // Still the one save, at version 3: nothing was sent beside it.
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { n: 1 });
    finish({ ok: true, version: 4 });
    await pause(0);
    // At once, not after the rest of the debounce.
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(ENTRY, 4, { n: 2 });
    expect(c.getSnapshot()).toEqual({ version: 5, state: 'saved' });
    await pause(DEBOUNCE * 2);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('flushNow() while the save in flight is the only thing waiting sends it once', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>(() => new Promise<Result>((resolve) => (finish = resolve)));
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    c.flushNow();
    finish({ ok: true, version: 4 });
    await pause(DEBOUNCE * 2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
  });

  it('flushNow() during a save that fails leaves the edit to the debounce, as before', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>().mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    save.mockResolvedValueOnce({ ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    c.schedule({ n: 2 });
    c.flushNow();
    finish({ ok: false, code: 'error' });
    await pause(0);
    expect(c.getSnapshot().state).toBe('error');
    expect(save).toHaveBeenCalledTimes(1);
    await pause();
    expect(save).toHaveBeenLastCalledWith(ENTRY, 3, { n: 2 });
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
  });

  it('flushNow() never sends edits held for a publish request (§5.5): they go on release', async () => {
    const save = saveAnswering({ ok: true, version: 4 }, { ok: true, version: 5 });
    const c = controllerFor(save);
    c.schedule({ title: 'Birt' });
    const prepared = await c.prepareToPublish();
    expect(prepared).toMatchObject({ ok: true, version: 4 });
    c.schedule({ title: 'Birt, og meira' });
    c.flushNow();
    await pause(DEBOUNCE * 2);
    expect(save).toHaveBeenCalledTimes(1);
    if (prepared.ok) prepared.release();
    await pause(0);
    expect(save).toHaveBeenLastCalledWith(ENTRY, 4, { title: 'Birt, og meira' });
  });

  it('flushNow() saves nothing in a conflict, for a restored copy, after sign-out or after unmount', async () => {
    const conflicted = saveAnswering({ ok: false, code: 'version_conflict' });
    const a = controllerFor(conflicted);
    a.schedule({ n: 1 });
    await pause();
    a.schedule({ n: 2 });
    a.flushNow();
    await pause(DEBOUNCE);
    expect(conflicted).toHaveBeenCalledTimes(1);

    const store = { read: () => ({ version: 3, data: { title: 'Geymt' } }), write: vi.fn(), clear: vi.fn() } satisfies UnsavedStore;
    const restoredSave = saveAnswering({ ok: true, version: 4 });
    const b = controllerFor(restoredSave, { store });
    b.start();
    b.schedule({ title: 'Geymt og breytt' });
    b.flushNow();
    await pause(DEBOUNCE);
    expect(restoredSave).not.toHaveBeenCalled();

    const closedSave = saveAnswering({ ok: true, version: 4 });
    const d = controllerFor(closedSave);
    d.schedule({ n: 1 });
    d.close();
    d.flushNow();
    await pause(DEBOUNCE);
    expect(closedSave).not.toHaveBeenCalled();

    const goneSave = saveAnswering({ ok: true, version: 4 });
    const e = controllerFor(goneSave);
    e.schedule({ n: 1 });
    e.dispose(); // sends it once, itself
    e.flushNow();
    await pause(DEBOUNCE);
    expect(goneSave).toHaveBeenCalledTimes(1);
  });

  it('unsettled() is true from the first edit until its save has landed, and while one is in flight', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>(() => new Promise<Result>((resolve) => (finish = resolve)));
    const c = controllerFor(save);
    expect(c.unsettled()).toBe(false);
    c.schedule({ n: 1 });
    expect(c.unsettled()).toBe(true);
    await pause();
    expect(c.getSnapshot().state).toBe('saving');
    expect(c.unsettled()).toBe(true);
    finish({ ok: true, version: 4 });
    await pause(0);
    expect(c.unsettled()).toBe(false);
  });

  it('unsettled() stays true while changes are kept and not saved: an error, a conflict, a lost session, a restored copy', async () => {
    for (const code of ['error', 'version_conflict', 'auth'] as const) {
      const c = controllerFor(saveAnswering({ ok: false, code }));
      c.schedule({ n: 1 });
      await pause();
      expect(c.unsettled()).toBe(true);
    }
    const store = { read: () => ({ version: 3, data: { title: 'Geymt' } }), write: vi.fn(), clear: vi.fn() } satisfies UnsavedStore;
    const restored = controllerFor(saveAnswering(), { store });
    restored.start();
    expect(restored.unsettled()).toBe(true);
    restored.discardRestored();
    expect(restored.unsettled()).toBe(false);
  });

  it('unsettled() is false after sign-out, which drops the changes for good', async () => {
    const c = controllerFor(saveAnswering({ ok: true, version: 4 }));
    c.schedule({ n: 1 });
    c.close();
    expect(c.unsettled()).toBe(false);
  });

  it('abandon() (the entry went to the trash) drops what waits and the tab\'s copy, sends nothing more and keeps the state', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>(() => new Promise<Result>((resolve) => (finish = resolve)));
    const store = { read: () => null, write: vi.fn(), clear: vi.fn() } satisfies UnsavedStore;
    const c = controllerFor(save, { store });
    c.schedule({ n: 1 });
    await pause();
    c.schedule({ n: 2 });
    expect(c.unsettled()).toBe(true);
    store.clear.mockClear();
    c.abandon();
    expect(c.unsettled()).toBe(false);
    expect(c.pendingData()).toBeNull();
    expect(store.clear).toHaveBeenCalledWith(ENTRY);
    // Not „signed out“: the page is on its way to the list.
    expect(c.getSnapshot().state).toBe('saving');
    store.write.mockClear();
    finish({ ok: true, version: 4 });
    c.flushNow();
    c.saveNow();
    c.schedule({ n: 3 });
    await pause(DEBOUNCE * 2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(store.write).not.toHaveBeenCalled();
    expect(c.unsettled()).toBe(false);
  });

  describe('the hook', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    let hidden = false;
    beforeEach(() => {
      hidden = false;
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    });
    afterEach(() => {
      delete (document as { visibilityState?: unknown }).visibilityState;
    });

    const mount = async (save: Save) => {
      let seen: ReturnType<typeof useAutosave> | undefined;
      const Probe = (): ReactElement => {
        seen = useAutosave({ entryId: ENTRY, initialVersion: 3, save });
        return createElement('p', null, seen.state);
      };
      const host = document.createElement('div');
      const root = createRoot(host);
      await act(async () => root.render(createElement(Probe)));
      return { host, root, schedule: (data: unknown) => act(async () => seen!.schedule(data)) };
    };
    /** Whether the browser would ask before leaving: a `beforeunload` that is cancelled. */
    const leaving = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    it('saves what waits when the tab is hidden, and nothing when it is shown again', async () => {
      const save = saveAnswering({ ok: true, version: 4 }, { ok: true, version: 5 });
      const { host, root, schedule } = await mount(save);
      await schedule({ title: 'x' });
      hidden = true;
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await pause(0);
      });
      expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'x' });
      expect(host.textContent).toBe('saved');
      await schedule({ title: 'xy' });
      hidden = false;
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await pause(0);
      });
      expect(save).toHaveBeenCalledTimes(1);
      await act(async () => root.unmount());
    });

    it('saves what waits when the page is hidden for good (pagehide)', async () => {
      const save = saveAnswering({ ok: true, version: 4 });
      const { root, schedule } = await mount(save);
      await schedule({ title: 'x' });
      await act(async () => {
        window.dispatchEvent(new Event('pagehide'));
        await pause(0);
      });
      expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'x' });
      await act(async () => root.unmount());
    });

    it('asks before the tab is left only while a save is pending or in flight, and sends the save as it asks', async () => {
      let finish!: (r: Result) => void;
      const save = vi.fn<Save>(() => new Promise<Result>((resolve) => (finish = resolve)));
      const { host, root, schedule } = await mount(save);
      // Nothing typed: the tab closes without a question.
      expect(leaving()).toBe(false);
      await schedule({ title: 'x' });
      // Pending: asked, and the save goes at once.
      await act(async () => {
        expect(leaving()).toBe(true);
        await pause(0);
      });
      expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'x' });
      // In flight: still asked, and no second save.
      expect(host.textContent).toBe('saving');
      expect(leaving()).toBe(true);
      expect(save).toHaveBeenCalledTimes(1);
      await act(async () => {
        finish({ ok: true, version: 4 });
        await pause(0);
      });
      // Saved: no question.
      expect(host.textContent).toBe('saved');
      expect(leaving()).toBe(false);
      await act(async () => root.unmount());
    });

    it('listens for the tab being left only while something is unsaved, and never after the form is gone', async () => {
      const added = vi.spyOn(window, 'addEventListener');
      const removed = vi.spyOn(window, 'removeEventListener');
      const count = (spy: typeof added | typeof removed) => spy.mock.calls.filter(([type]) => type === 'beforeunload').length;
      const save = saveAnswering({ ok: true, version: 4 });
      const { root, schedule } = await mount(save);
      expect(count(added)).toBe(0);
      await schedule({ title: 'x' });
      expect(count(added)).toBe(1);
      expect(count(removed)).toBe(0);
      await act(async () => {
        await pause();
      });
      expect(count(removed)).toBe(1);
      await schedule({ title: 'xy' });
      expect(count(added)).toBe(2);
      await act(async () => root.unmount());
      expect(count(removed)).toBe(2);
      expect(leaving()).toBe(false);
      added.mockRestore();
      removed.mockRestore();
    });
  });
});

// WR-14: ⌘S saves now.
describe('saveNow(): the editor asks for a save (WR-14)', () => {
  it('sends what waits at once', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    c.saveNow();
    await pause(0);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { n: 1 });
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
  });

  it('with nothing waiting, sends nothing', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save);
    c.saveNow();
    await pause(DEBOUNCE);
    expect(save).not.toHaveBeenCalled();
    expect(c.getSnapshot()).toEqual({ version: 3, state: 'idle' });
  });

  it.each(['error', 'auth'] as const)('after a save that answered %s, tries again with what is kept', async (code) => {
    const save = saveAnswering({ ok: false, code }, { ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    expect(save).toHaveBeenCalledTimes(1);
    c.saveNow();
    await pause(0);
    expect(save).toHaveBeenLastCalledWith(ENTRY, 3, { n: 1 });
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
  });

  it('decides nothing in a conflict or for a restored copy: the notice asks the editor', async () => {
    const conflicted = saveAnswering({ ok: false, code: 'version_conflict' }, { ok: true, version: 9 });
    const a = controllerFor(conflicted);
    a.schedule({ n: 1 });
    await pause();
    a.saveNow();
    await pause(DEBOUNCE);
    expect(conflicted).toHaveBeenCalledTimes(1);
    expect(a.getSnapshot().state).toBe('conflict');

    const store = { read: () => ({ version: 3, data: { title: 'Geymt' } }), write: vi.fn(), clear: vi.fn() } satisfies UnsavedStore;
    const restoredSave = saveAnswering({ ok: true, version: 4 });
    const b = controllerFor(restoredSave, { store });
    b.start();
    b.saveNow();
    await pause(DEBOUNCE);
    expect(restoredSave).not.toHaveBeenCalled();
    expect(b.getSnapshot().state).toBe('restored');
  });

  it('starts no second save while one is in flight, and never sends edits held for a publish request', async () => {
    let finish!: (r: Result) => void;
    const save = vi.fn<Save>().mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    save.mockResolvedValue({ ok: true, version: 5 });
    const c = controllerFor(save);
    c.schedule({ n: 1 });
    await pause();
    c.schedule({ n: 2 });
    c.saveNow();
    await pause(0);
    expect(save).toHaveBeenCalledTimes(1);
    finish({ ok: true, version: 4 });
    await pause(0);
    expect(save).toHaveBeenLastCalledWith(ENTRY, 4, { n: 2 });

    const prepared = await c.prepareToPublish();
    expect(prepared).toMatchObject({ ok: true, version: 5 });
    c.schedule({ n: 3 });
    c.saveNow();
    await pause(DEBOUNCE);
    expect(save).toHaveBeenCalledTimes(2);
    if (prepared.ok) prepared.release();
    await pause(0);
    expect(save).toHaveBeenLastCalledWith(ENTRY, 5, { n: 3 });
  });
});

describe('a form of another version of the type (`outdated`)', () => {
  it('sends nothing more, keeps what is typed, and lets nothing be published', async () => {
    const save = saveAnswering({ ok: false, code: 'outdated' }, { ok: true, version: 4 });
    const c = controllerFor(save);
    c.schedule({ title: 'Gamalt snið' });
    await pause();
    expect(c.getSnapshot()).toEqual({ version: 3, state: 'outdated' });
    c.schedule({ title: 'Gamalt snið, meira' });
    c.retry();
    c.saveNow();
    c.flushNow();
    await pause();
    c.dispose();
    await pause();
    expect(save).toHaveBeenCalledTimes(1);
    expect(c.pendingData()).toEqual({ title: 'Gamalt snið, meira' });
    expect([c.unsettled(), await c.settle(), await c.prepareToPublish()]).toEqual([true, false, { ok: false }]);
  });

  it('the tab\'s copy says which version it was made in, and one of another is never put into this form', async () => {
    const copies = new Map<string, UnsavedCopy>();
    const store: UnsavedStore = { read: (id) => copies.get(id) ?? null, write: (id, copy) => void copies.set(id, copy), clear: (id) => void copies.delete(id) };
    const before = controllerFor(saveAnswering(), { store, schemaVersion: 1 });
    before.schedule({ heading: 'Gamalt snið' });
    expect(copies.get(ENTRY)).toEqual({ version: 3, data: { heading: 'Gamalt snið' }, schemaVersion: 1 });
    const onRestore = vi.fn();
    const same = controllerFor(saveAnswering(), { store, schemaVersion: 1, onRestore });
    same.start();
    expect([same.getSnapshot().state, onRestore.mock.calls.length]).toEqual(['restored', 1]);
    const after = controllerFor(saveAnswering(), { store, schemaVersion: 2, onRestore });
    after.start();
    expect([after.getSnapshot().state, onRestore.mock.calls.length, copies.size]).toEqual(['idle', 1, 0]);
  });
});

describe('a request that outlives the page (WR-13)', () => {
  type Exit = NonNullable<ConstructorParameters<typeof AutosaveController>[0]['exit']>;
  const STORED = { title: 'Upphaf', excerpt: 'Inngangur' };
  const AT = '2026-12-28T12:00:00.000Z';
  const exitAnswering = (...results: Result[]) => {
    const queue = [...results];
    return vi.fn<Exit>(async () => queue.shift() ?? { ok: false, code: 'error' });
  };
  const marks = (...initial: LeftUnsaved[]) => {
    const held = new Map(initial.map((mark) => [mark.form, mark]));
    const store: LeftStore = { read: () => [...held.values()], write: (_id, mark) => void held.set(mark.form, mark), clear: (_id, form) => void held.delete(form) };
    return { store, held: () => [...held.values()][0] ?? null, all: () => [...held.values()] };
  };
  beforeEach(() => vi.setSystemTime(new Date(AT)));

  it('a hidden tab sends only what changed since the draft it holds, and its answer is a save\'s', async () => {
    const save = saveAnswering({ ok: true, version: 6 });
    const exit = exitAnswering({ ok: true, version: 4 }, { ok: true, version: 5 });
    const c = controllerFor(save, { exit, initialData: STORED });
    c.schedule({ title: 'Nýtt', excerpt: 'Inngangur' });
    c.flushNow();
    await pause(0);
    expect(exit).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { set: { title: 'Nýtt' }, unset: [] });
    expect(c.getSnapshot()).toEqual({ version: 4, state: 'saved' });
    // What is changed next is said from what that save stored, at its version.
    c.schedule({ title: 'Nýtt' });
    c.flushNow();
    await pause(0);
    expect(exit).toHaveBeenLastCalledWith(ENTRY, 4, { set: {}, unset: ['excerpt'] });
    // Back in the tab, the autosave goes on with the whole document.
    c.schedule({ title: 'Nýrra' });
    await pause();
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 5, { title: 'Nýrra' });
  });

  it('⌘S, the debounce and leaving inside the CMS send the ordinary save', async () => {
    const save = saveAnswering({ ok: true, version: 4 }, { ok: true, version: 5 }, { ok: true, version: 6 });
    const exit = exitAnswering();
    const c = controllerFor(save, { exit, initialData: STORED });
    c.schedule({ n: 1 });
    c.saveNow();
    await pause(0);
    c.schedule({ n: 2 });
    await pause();
    c.schedule({ n: 3 });
    c.dispose();
    await pause(0);
    expect([save.mock.calls.length, exit.mock.calls.length]).toEqual([3, 0]);
  });

  it('more than such a request can carry goes as an ordinary save', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const c = controllerFor(save, { exit: () => null, initialData: STORED });
    c.schedule({ title: 'Langt' });
    c.flushNow();
    await pause(0);
    expect(save).toHaveBeenCalledExactlyOnceWith(ENTRY, 3, { title: 'Langt' });
  });

  it('after a conflict the changes are said from the version kept over, and the save says that it goes over it', async () => {
    const save = saveAnswering({ ok: false, code: 'version_conflict' }, { ok: false, code: 'error' });
    const exit = exitAnswering({ ok: true, version: 6 });
    const c = controllerFor(save, { exit, initialData: STORED, loadLatest: async () => ({ ok: true, version: 5, data: { title: 'Þeirra', excerpt: 'Annar' } }) });
    c.schedule({ title: 'Mitt', excerpt: 'Inngangur' });
    await pause();
    c.keepMine();
    await pause(0); // fails
    c.schedule({ title: 'Mitt', excerpt: 'Annar' });
    c.flushNow();
    await pause(0);
    expect(exit).toHaveBeenCalledExactlyOnceWith(ENTRY, 5, { set: { title: 'Mitt' }, unset: [] }, true);
  });

  it('a restored copy of an older version, whose draft is not known here, is sent whole', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const exit = exitAnswering();
    const store = { read: () => ({ version: 2, data: { title: 'Geymt' } }), write: vi.fn(), clear: vi.fn() } satisfies UnsavedStore;
    const c = controllerFor(save, { exit, store, initialData: STORED });
    c.start();
    c.saveRestored();
    await pause(0);
    expect([save.mock.calls[0]![2], exit.mock.calls.length]).toEqual([{ title: 'Geymt' }, 0]);
  });

  it('leave() also sends edits held for a publish request, which hiding does not', async () => {
    const save = saveAnswering({ ok: true, version: 4 });
    const exit = exitAnswering({ ok: true, version: 5 });
    const c = controllerFor(save, { exit, initialData: STORED });
    c.schedule({ title: 'Birt' });
    expect(await c.prepareToPublish()).toMatchObject({ ok: true, version: 4 });
    c.schedule({ title: 'Birt, og meira' });
    c.flushNow();
    await pause(0);
    expect(exit).not.toHaveBeenCalled();
    c.leave();
    await pause(0);
    expect(exit).toHaveBeenCalledExactlyOnceWith(ENTRY, 4, { set: { title: 'Birt, og meira' }, unset: [] });
  });

  it('notes a save on its way with the version the form last knew, and its landing removes the note', async () => {
    let finish!: (r: Result) => void;
    const { store: left, held } = marks();
    const c = controllerFor(saveAnswering(), { exit: () => new Promise<Result>((resolve) => (finish = resolve)), initialData: STORED, left });
    c.leave();
    expect(held()).toBeNull(); // nothing unsaved, nothing to note
    c.schedule({ title: 'x' });
    c.leave();
    expect(held()).toEqual({ form: expect.any(String), base: 3, at: AT, digest: digestOf({ title: 'x' }) });
    finish({ ok: true, version: 4 });
    await pause(0);
    expect(held()).toBeNull();
  });

  it('notes the version it last knew whatever became of the save: typed during one, in a conflict, after a refusal or a failure', async () => {
    const during = marks();
    const a = controllerFor(vi.fn<Save>(() => new Promise<Result>(() => undefined)), { exit: exitAnswering(), initialData: STORED, left: during.store });
    a.schedule({ n: 1 });
    await pause();
    a.schedule({ n: 2 });
    a.leave();
    expect(during.held()).toMatchObject({ base: 3, digest: digestOf({ n: 2 }) });
    for (const code of ['version_conflict', 'auth', 'outdated', 'invalid', 'error'] as const) {
      const { store: left, held } = marks();
      const c = controllerFor(saveAnswering({ ok: false, code }), { exit: exitAnswering(), initialData: STORED, left });
      c.schedule({ n: 1 });
      await pause();
      c.leave();
      expect(held(), code).toMatchObject({ base: 3 });
    }
  });

  it('notes nothing when what waits is what the draft held: a letter typed and taken away', async () => {
    const { store: left, held } = marks();
    const c = controllerFor(saveAnswering(), { exit: () => new Promise<Result>(() => undefined), initialData: STORED, left });
    c.schedule({ ...STORED, title: 'Upphafs' });
    c.schedule({ ...STORED });
    c.leave();
    expect(held()).toBeNull();
  });

  it('but does, with no version, while a save of something else is on its way or was never answered', async () => {
    for (const save of [() => new Promise<Result>(() => undefined), () => Promise.reject(new Error('network')), async (): Promise<Result> => ({ ok: false, code: 'error' })]) {
      const { store: left, held } = marks();
      const c = controllerFor(vi.fn<Save>(save), { exit: () => new Promise<Result>(() => undefined), initialData: STORED, left });
      c.schedule({ ...STORED, title: 'Annað' });
      await pause();
      c.schedule({ ...STORED });
      c.leave();
      expect(held()).toMatchObject({ base: null, digest: digestOf(STORED) });
    }
    // A refused one is not there.
    const { store: left, held } = marks();
    const c = controllerFor(saveAnswering({ ok: false, code: 'auth' }), { initialData: STORED, left });
    c.schedule({ ...STORED, title: 'Annað' });
    await pause();
    c.schedule({ ...STORED });
    c.leave();
    expect(held()).toBeNull();
  });

  it('a page that comes back, a sign-out and an entry put in the trash take the note away', async () => {
    for (const act of ['returned', 'close', 'abandon'] as const) {
      const { store: left, held } = marks();
      const c = controllerFor(saveAnswering(), { left });
      c.schedule({ n: 1 });
      await pause();
      c.leave();
      expect(held()).not.toBeNull();
      c[act]();
      expect(held(), act).toBeNull();
    }
  });

  describe('the next visit', () => {
    const TYPED = { title: 'Síðustu orðin' };
    const mark = (over: Partial<LeftUnsaved> = {}): LeftUnsaved => ({ form: 'f1', base: 3, at: AT, digest: digestOf(TYPED), ...over });
    const visit = async (mark: LeftUnsaved[], extra: Partial<ConstructorParameters<typeof AutosaveController>[0]>, later = LEFT_WAIT_MS) => {
      const { store: left, all } = marks(...mark);
      const onLeftUnsaved = vi.fn();
      vi.setSystemTime(Date.parse(AT) + later);
      const loadLatest = vi.fn(async () => ({ ok: true as const, version: extra.initialVersion ?? 3, data: extra.initialData ?? STORED }));
      controllerFor(saveAnswering(), { left, onLeftUnsaved, initialData: STORED, loadLatest, ...extra }).start();
      await pause(0);
      reads = loadLatest.mock.calls.length;
      return { said: onLeftUnsaved.mock.calls.map(([said]) => said as LeftSaid[]), kept: all().length };
    };
    /** How often the last visit read the draft. */
    let reads = 0;
    const lost = { said: [[{ at: AT, lost: true }]], kept: 0 };
    const unsure = { said: [[{ at: AT, lost: false }]], kept: 0 };
    const nothing = { said: [], kept: 0 };
    /** Of a copy that doesn't say when it was made: the time is the visit's. */
    const unsure0 = () => ({ said: [[{ at: new Date().toISOString(), lost: false }]], kept: 0 });

    it('says nothing when the draft holds what was typed, whoever saved it, whatever the note says was sent', async () => {
      expect(await visit([mark()], { initialVersion: 4, initialData: { title: 'Síðustu orðin' } })).toEqual(nothing);
      expect(await visit([mark()], { initialVersion: 9, initialData: TYPED }, 0)).toEqual(nothing);
      expect(await visit([mark({ base: null })], { initialVersion: 4, initialData: TYPED })).toEqual(nothing);
    });

    it('waits while the save may still be landing, and is decided at the visit after', async () => {
      expect(await visit([mark()], { initialVersion: 3 }, LEFT_WAIT_MS - 1)).toEqual({ said: [], kept: 1 });
      expect(await visit([mark({ base: null })], { initialVersion: 4 }, 0)).toEqual({ said: [], kept: 1 });
      // A clock that was set back holds nothing for ever.
      expect(await visit([mark()], { initialVersion: 3 }, -60_000)).toEqual(lost);
    });

    it('says it is lost only when the draft is where the form last knew it', async () => {
      expect(await visit([mark()], { initialVersion: 3 })).toEqual(lost);
    });

    it('says it is not known when the draft has moved on, or the form knew no version', async () => {
      expect(await visit([mark({ base: null })], { initialVersion: 3 })).toEqual(unsure);
      expect(await visit([mark({ base: null })], { initialVersion: 4 })).toEqual(unsure);
      expect(await visit([mark()], { initialVersion: 4 })).toEqual(unsure);
      expect(await visit([mark({ base: 5 })], { initialVersion: 9 })).toEqual(unsure);
    });

    it('decides each form\'s note by itself, and says them together', async () => {
      const later = '2026-12-28T12:01:00.000Z';
      expect(await visit([mark({ form: 'f2', base: 4, at: later }), mark(), mark({ form: 'f3', digest: digestOf(STORED) })], { initialVersion: 4 }, 120_000)).toEqual({ said: [[{ at: AT, lost: false }, { at: later, lost: true }]], kept: 0 });
    });

    it('says nothing of what this tab still has, and what it has and cannot show as any other', async () => {
      const store = { read: () => ({ version: 3, data: TYPED }), write: vi.fn(), clear: vi.fn() } satisfies UnsavedStore;
      expect(await visit([mark({ base: null })], { store }, 0)).toEqual(nothing);
      // Another tab's is said beside the offer.
      expect(await visit([mark({ base: null }), mark({ form: 'f2', digest: 'x' })], { store })).toEqual(lost);
      // Of another version of the type: it can't be shown.
      const older = { read: () => ({ version: 3, data: TYPED, schemaVersion: 1 }), write: vi.fn(), clear: vi.fn() } satisfies UnsavedStore;
      expect(await visit([mark()], { store: older, schemaVersion: 2 })).toEqual(lost);
      expect(await visit([mark()], { store: older, schemaVersion: 2, initialVersion: 4 })).toEqual(unsure);
      // The save may still be landing: the note is kept, though the copy is not.
      expect(await visit([mark()], { store: older, schemaVersion: 2 }, 0)).toEqual({ said: [], kept: 1 });
    });

    it('a copy it cannot show, with no note of it: read afresh, nothing when the draft holds it, else not known and never lost', async () => {
      const copyOf = (copy: UnsavedCopy) => ({ store: { read: () => ({ schemaVersion: 1, ...copy }), write: vi.fn(), clear: vi.fn() } satisfies UnsavedStore, schemaVersion: 2 });
      const older = copyOf({ version: 3, data: TYPED });
      expect(await visit([], older)).toEqual(unsure0());
      expect(reads).toBe(1);
      expect(await visit([], { ...older, initialVersion: 4 })).toEqual(unsure0());
      // D: the page is an old one, and the draft has the text by now.
      expect(await visit([], { ...older, loadLatest: async () => ({ ok: true, version: 4, data: TYPED }) })).toEqual(nothing);
      // It could not be read: noted for the visit after, without the text and without a version.
      const { store: left, held } = marks();
      const c = controllerFor(saveAnswering(), { left, ...older, initialData: STORED, loadLatest: () => Promise.reject(new Error('network')) });
      c.start();
      await pause(0);
      expect(held()).toEqual({ form: expect.any(String), base: null, at: new Date().toISOString(), digest: digestOf(TYPED) });
      // A new entry's first save may have made the entry before the deploy.
      const fresh = { slot: 'new:t1:news', key: 'k2', create: vi.fn() };
      expect(await visit([], { ...copyOf({ version: 1, data: TYPED, creationKey: 'k1' }), entryId: null, fresh, initialVersion: 1, initialData: {} })).toEqual(unsure0());
      expect(reads).toBe(0);
    });

    it('reads the draft once when there is a note to decide, and never when there is none', async () => {
      await visit([mark(), mark({ form: 'f2', base: null })], {});
      expect(reads).toBe(1);
      expect(await visit([], {})).toEqual(nothing);
      expect(reads).toBe(0);
    });

    it('a read that fails says nothing and keeps the note, and the visit after says it', async () => {
      for (const loadLatest of [async () => ({ ok: false as const, code: 'error' as const }), () => Promise.reject(new Error('network'))]) {
        const { store: left, all } = marks(mark());
        const said = vi.fn();
        vi.setSystemTime(Date.parse(AT) + LEFT_WAIT_MS);
        controllerFor(saveAnswering(), { left, onLeftUnsaved: said, initialData: STORED, loadLatest }).start();
        await pause(0);
        expect([said.mock.calls.length, all().length]).toEqual([0, 1]);
        controllerFor(saveAnswering(), { left, onLeftUnsaved: said, initialData: STORED, loadLatest: async () => ({ ok: true, version: 3, data: STORED }) }).start();
        await pause(0);
        expect([said.mock.calls, all().length]).toEqual([[[[{ at: AT, lost: true }]]], 0]);
      }
    });

    it('left again before the read is answered, or a note that changed meanwhile: kept for the visit after', async () => {
      for (const meanwhile of ['dispose', 'close', 'changed'] as const) {
        const { store: left, all } = marks(mark());
        const said = vi.fn();
        let answer!: () => void;
        vi.setSystemTime(Date.parse(AT) + LEFT_WAIT_MS);
        const c = controllerFor(saveAnswering(), { left, onLeftUnsaved: said, initialData: STORED, loadLatest: () => new Promise((resolve) => (answer = () => resolve({ ok: true, version: 3, data: STORED }))) });
        c.start();
        if (meanwhile === 'changed') left.write(ENTRY, mark({ base: 4 }));
        else c[meanwhile]();
        answer();
        await pause(0);
        expect([said.mock.calls.length, all().length], meanwhile).toEqual([0, 1]);
      }
    });
  });

  // Whole visits, over the browser's own storage and a draft the forms of one editor and others save into.
  describe('one editor with the entry open twice', () => {
    const USER = '00000000-0000-4000-8000-0000000000b1';
    let draft: { version: number; data: Record<string, unknown> };
    const said: LeftSaid[] = [];
    beforeEach(() => {
      localStorage.clear();
      said.length = 0;
      draft = { version: 5, data: { title: 'Upphaf' } };
    });
    /** The server's version rule. */
    const store = (version: number, data: Record<string, unknown>): Result => {
      if (version !== draft.version) return { ok: false, code: 'version_conflict' };
      draft = { version: version + 1, data };
      return { ok: true, version: draft.version };
    };
    /** A tab on the entry. Its exit save is sent and `exit` says what becomes of it. */
    const tab = (exit: (send: () => Result) => ReturnType<Exit> = async (send) => send()) => {
      const c = controllerFor(async (_id, version, data) => store(version, data as Record<string, unknown>), {
        initialVersion: draft.version,
        initialData: draft.data,
        left: leftStore(USER),
        loadLatest: async () => ({ ok: true, ...draft }),
        exit: (_id, version, change) => exit(() => store(version, { ...draft.data, ...change.set })),
        onLeftUnsaved: (all) => void said.push(...all),
      });
      c.start();
      return c;
    };
    /** The tab is gone with its page: no answer reaches it any more. */
    const gone = () => new Promise<Result>(() => undefined);
    const reopened = async (after = LEFT_WAIT_MS) => {
      await pause(after);
      tab();
      await pause(0);
      return said.map(({ lost }) => (lost ? 'lost' : 'unsure'));
    };
    const save = async (c: AutosaveController, title: string) => {
      c.schedule({ title });
      await pause();
    };

    it('a tab open since before the other\'s saves closes, and its save is refused: that it is not known is said', async () => {
      const [a, b] = [tab((send) => (send(), gone())), tab()];
      for (const title of ['6', '7', '8', '9']) await save(b, title);
      a.schedule({ title: 'Setning úr A' });
      a.leave();
      expect(draft).toEqual({ version: 9, data: { title: '9' } });
      expect(await reopened()).toEqual(['unsure']);
    });

    it('a tab still open that saves takes no other tab\'s note away', async () => {
      const [a, b] = [tab(gone), tab()];
      a.schedule({ title: 'Setning úr A' });
      a.leave();
      await save(b, 'Úr B');
      b.leave();
      expect(await reopened()).toEqual(['unsure']);
      said.length = 0;
      expect(await reopened()).toEqual([]);
    });

    it('nor does a tab that comes back, or one that notes something of its own', async () => {
      const [a, b] = [tab(gone), tab(gone)];
      a.schedule({ title: 'Úr A' });
      a.leave();
      b.schedule({ title: 'Úr B' });
      b.leave();
      b.returned();
      b.leave();
      expect(await reopened()).toEqual(['lost', 'lost']);
    });

    it('an exit save that landed and was saved over by a colleague, or migrated, is not called lost', async () => {
      const a = tab((send) => (send(), gone()));
      a.schedule({ title: 'Úr A' });
      a.leave();
      expect(store(6, { title: 'Úr A, og frá öðrum' }).ok).toBe(true);
      expect(await reopened()).toEqual(['unsure']);
    });

    it('a hidden tab\'s save landed and its answer was dropped: nothing is said, or that it is not known once others have saved', async () => {
      for (const [then, expected] of [[() => undefined, []], [() => store(6, { title: 'Annað' }), ['unsure']]] as const) {
        draft = { version: 5, data: { title: 'Upphaf' } };
        said.length = 0;
        const a = tab((send) => (send(), Promise.reject(new Error('network'))));
        a.schedule({ title: 'Úr A' });
        a.flushNow();
        await pause(0);
        expect(a.getSnapshot().state).toBe('error');
        a.leave();
        then();
        expect(await reopened()).toEqual(expected);
      }
    });

    it('opened again within a second of closing: nothing yet; and nothing after when it landed', async () => {
      let send!: () => Result;
      const a = tab((s) => ((send = s), gone()));
      a.schedule({ title: 'Úr A' });
      a.leave();
      expect(await reopened(1000)).toEqual([]);
      send();
      expect(await reopened()).toEqual([]);
    });

    it('left inside the CMS with a save on its way: noted until it lands, and at the version of the last one answered', async () => {
      const notes = () => leftStore(USER).read(ENTRY);
      const answers: ((r: Result) => void)[] = [];
      const slow = () =>
        controllerFor(vi.fn<Save>(() => new Promise((resolve) => answers.push(resolve))), { left: leftStore(USER), initialVersion: 5, initialData: draft.data });
      const a = slow();
      a.schedule({ title: 'x' });
      a.dispose();
      expect(notes()).toMatchObject([{ base: 5, digest: digestOf({ title: 'x' }) }]);
      answers.shift()!({ ok: true, version: 6 });
      await pause(0);
      expect(notes()).toEqual([]);
      // Typed while one was on its way: that is what the note is of, and it says when it has been sent.
      const b = slow();
      b.schedule({ title: 'y' });
      await pause();
      b.schedule({ title: 'yy' });
      b.dispose();
      expect(notes()).toMatchObject([{ base: 5, digest: digestOf({ title: 'yy' }) }]);
      answers.shift()!({ ok: true, version: 6 });
      await pause(0);
      expect(notes()).toMatchObject([{ base: 6, digest: digestOf({ title: 'yy' }) }]);
      answers.shift()!({ ok: false, code: 'version_conflict' });
      await pause(0);
      expect(notes()).toMatchObject([{ base: 6 }]);
    });

    /** A page Next.js brings back as it was read. */
    const cached = async (version: number, data: Record<string, unknown>, extra: Partial<ConstructorParameters<typeof AutosaveController>[0]> = {}) => {
      const c = controllerFor(async (_id, at, typed) => store(at, typed as Record<string, unknown>), {
        initialVersion: version,
        initialData: data,
        left: leftStore(USER),
        loadLatest: async () => ({ ok: true, ...draft }),
        onLeftUnsaved: (all) => void said.push(...all),
        ...extra,
      });
      c.start();
      await pause(0);
      return c;
    };

    it('a page brought back as it was before the exit save landed says nothing: the draft holds the text', async () => {
      const a = tab((send) => (send(), gone()));
      a.schedule({ title: 'Úr A' });
      a.leave();
      expect(draft).toEqual({ version: 6, data: { title: 'Úr A' } });
      await pause(LEFT_WAIT_MS);
      await cached(5, { title: 'Upphaf' });
      expect([said, leftStore(USER).read(ENTRY)]).toEqual([[], []]);
    });

    it('nor does such a page call it lost once somebody has saved over it', async () => {
      const a = tab((send) => (send(), gone()));
      a.schedule({ title: 'Úr A' });
      a.leave();
      store(6, { title: 'Annað' });
      await pause(LEFT_WAIT_MS);
      await cached(5, { title: 'Upphaf' });
      expect(said).toMatchObject([{ lost: false }]);
    });

    describe('a copy offered after a reload, and left with no choice made', () => {
      const copies = new Map<string, UnsavedCopy>();
      const kept: UnsavedStore = { read: (id) => copies.get(id) ?? null, write: (id, copy) => void copies.set(id, copy), clear: (id) => void copies.delete(id) };
      /** Typed at version 5 and reloaded: the page was read at 5, and then the exit save landed, or never did. */
      const offered = async (landed: boolean) => {
        copies.clear();
        const before = await cached(5, { title: 'Upphaf' }, { store: kept, exit: () => gone() });
        before.schedule({ title: 'Mitt' });
        before.leave();
        const c = await cached(5, { title: 'Upphaf' }, { store: kept, exit: () => gone() });
        if (landed) store(5, { title: 'Mitt' });
        expect(c.getSnapshot()).toEqual({ version: 5, state: 'restored' });
        return c;
      };

      it('it had landed and a colleague has saved since: that it is not known is said', async () => {
        const c = await offered(true);
        c.leave();
        expect(leftStore(USER).read(ENTRY)).toMatchObject([{ base: null }]);
        store(6, { title: 'Annað' });
        expect(await reopened()).toEqual(['unsure']);
      });

      it('it had landed: nothing is said; it never did: that is not known, for a copy does not prove what it was made from', async () => {
        (await offered(true)).leave();
        expect(await reopened()).toEqual([]);
        draft = { version: 5, data: { title: 'Upphaf' } };
        (await offered(false)).leave();
        expect(await reopened()).toEqual(['unsure']);
      });

      it('chosen, refused as a conflict and left there: it may still be the save that landed', async () => {
        const c = await offered(true);
        store(6, { title: 'Annað' });
        c.saveRestored();
        await pause(0);
        expect(c.getSnapshot().state).toBe('conflict');
        c.leave();
        expect(await reopened()).toEqual(['unsure']);
      });

      it('nor is what is typed after it said to be lost', async () => {
        const c = await offered(true);
        c.schedule({ title: 'Mitt, og meira' });
        c.leave();
        expect(leftStore(USER).read(ENTRY)).toMatchObject([{ base: null, digest: digestOf({ title: 'Mitt, og meira' }) }]);
        expect(await reopened()).toEqual(['unsure']);
      });
    });

    it('a save with no answer that is sent again over a later version is not called lost: it may have landed before', async () => {
      const answers = [() => (store(5, { title: 'Mitt' }), store(6, { title: 'Annað' }), Promise.reject(new Error('network')))];
      const c = await cached(5, { title: 'Upphaf' }, {});
      const own = controllerFor(async (_id, at, typed) => answers.shift()?.() ?? (at === draft.version ? gone() : store(at, typed as Record<string, unknown>)), {
        initialVersion: 5,
        initialData: { title: 'Upphaf' },
        left: leftStore(USER),
        loadLatest: async () => ({ ok: true, ...draft }),
      });
      c.dispose();
      own.schedule({ title: 'Mitt' });
      await pause();
      own.retry();
      await pause(0);
      expect(own.getSnapshot()).toMatchObject({ state: 'conflict', theirs: { status: 'ready', version: 7 } });
      own.keepMine();
      own.leave();
      expect(await reopened()).toEqual(['unsure']);
    });

    // The behaviour reviews of 2026-12-29: text that was saved, and called lost by what the form had sent.
    describe('what was saved is never called lost', () => {
      const event = getModule('demo')!.types.find((one) => one.name === 'event')!;
      type Answer = 'ok' | 'lost' | 'dropped' | 'auth';
      const copies = new Map<string, UnsavedCopy>();
      /** A form over the draft whose saves meet `answer`: `lost`, saved and not told; `dropped`, never there. `real`: stored as the type's own validator leaves it. */
      const form = ({ real = false, kept = false }: { real?: boolean; kept?: boolean } = {}) => {
        const now: { answer: Answer } = { answer: 'ok' };
        const c = controllerFor(
          async (_id, version, data) => {
            if (now.answer === 'dropped') throw new Error('network');
            if (now.answer === 'auth') return { ok: false, code: 'auth' };
            const result = store(version, (real ? event.draftValidator().parse(data) : data) as Record<string, unknown>);
            if (now.answer === 'lost') throw new Error('network');
            return result;
          },
          {
            initialVersion: draft.version,
            initialData: draft.data,
            left: leftStore(USER),
            loadLatest: async () => ({ ok: true, ...draft }),
            onLeftUnsaved: (all) => void said.push(...all),
            ...(kept ? { store: { read: (id) => copies.get(id) ?? null, write: (id, copy) => void copies.set(id, copy), clear: (id) => void copies.delete(id) } } : {}),
          },
        );
        c.start();
        return { c, now };
      };
      const colleague = (title: string) => expect(store(draft.version, { title }).ok).toBe(true);
      beforeEach(() => copies.clear());

      it('A: saved with its answer lost, saved over, typed on and back, refused, and left in the conflict', async () => {
        const { c, now } = form();
        now.answer = 'lost';
        await save(c, 'X');
        colleague('Annað');
        now.answer = 'ok';
        c.schedule({ title: 'Xy' });
        await save(c, 'X');
        expect(c.getSnapshot().state).toBe('conflict');
        c.leave();
        expect(await reopened()).toEqual(['unsure']);
      });

      it('B: on its way while the editor types on and back, and saved over after it landed', async () => {
        const c = tab((send) => (send(), gone()));
        c.schedule({ title: 'X' });
        c.flushNow();
        c.schedule({ title: 'Y' });
        c.schedule({ title: 'X' });
        c.leave();
        colleague('Annað');
        expect(await reopened()).toEqual(['unsure']);
      });

      it('C: kept over a colleague\'s version, not saved, and its copy left unanswered after a reload', async () => {
        const { c, now } = form({ kept: true });
        now.answer = 'lost';
        await save(c, 'X');
        colleague('Annað');
        now.answer = 'ok';
        c.schedule({ title: 'Xy' });
        await save(c, 'X');
        now.answer = 'dropped';
        c.keepMine();
        await pause(0);
        c.leave();
        const { c: again } = form({ kept: true });
        await pause(0);
        expect([again.getSnapshot().state, copies.get(ENTRY)?.over, draft.version]).toEqual(['restored', true, 7]);
        again.leave();
        expect(await reopened()).toEqual(['unsure']);
      });

      it('E: stored without a key its type does not define, then a letter typed and taken away: nothing is unsaved', async () => {
        draft = { version: 5, data: { title: 'Upphaf', gone: 'x' } };
        const { c, now } = form({ real: true });
        c.schedule({ title: 'X', gone: 'x' });
        await pause();
        expect(draft).toEqual({ version: 6, data: { title: 'X' } });
        now.answer = 'dropped';
        c.schedule({ title: 'Xy', gone: 'x' });
        c.schedule({ title: 'X', gone: 'x' });
        c.leave();
        expect(await reopened()).toEqual([]);
      });

      it('F: the same through a reload, whose copy is left unanswered or typed back to what was saved', async () => {
        for (const back of [false, true]) {
          draft = { version: 5, data: { title: 'Upphaf', gone: 'x' } };
          said.length = 0;
          const { c, now } = form({ real: true, kept: true });
          c.schedule({ title: 'X', gone: 'x' });
          await pause();
          now.answer = 'auth';
          c.schedule({ title: 'Xy', gone: 'x' });
          if (!back) c.schedule({ title: 'X', gone: 'x' });
          await pause();
          c.leave();
          const { c: again } = form({ real: true, kept: true });
          await pause(0);
          expect(again.getSnapshot()).toEqual({ version: 6, state: 'restored' });
          if (back) again.schedule({ title: 'X', gone: 'x' });
          again.leave();
          expect(await reopened(), String(back)).toEqual(['unsure']);
        }
      });

      it('a closing save that landed without such a key is not known to have, and not lost', async () => {
        draft = { version: 5, data: { title: 'Upphaf', gone: 'x' } };
        const { c, now } = form({ real: true });
        now.answer = 'lost';
        c.schedule({ title: 'X', gone: 'x' });
        c.leave();
        expect(await reopened()).toEqual(['unsure']);
      });
    });

    it('nothing could be sent: lost when the draft is untouched, not known when somebody has saved', async () => {
      for (const [then, expected] of [[() => undefined, 'lost'], [() => store(5, { title: 'Annað' }), 'unsure']] as const) {
        draft = { version: 5, data: { title: 'Upphaf' } };
        said.length = 0;
        const a = tab(() => gone());
        a.schedule({ title: 'Úr A' });
        a.leave();
        then();
        expect(await reopened()).toEqual([expected]);
      }
    });

    it('typed after its own answered save and never sent: lost, at that save\'s version', async () => {
      const a = tab(() => gone());
      await save(a, 'Vistað');
      a.schedule({ title: 'Vistað, og meira' });
      a.leave();
      expect(leftStore(USER).read(ENTRY)).toMatchObject([{ base: 6 }]);
      expect(await reopened()).toEqual(['lost']);
    });

    it('sent, undone and closed before the answer: that the other text may be there is said as not known', async () => {
      const a = tab((send) => (send(), gone()));
      a.schedule({ title: 'Annað' });
      a.flushNow();
      a.schedule({ title: 'Upphaf' });
      a.leave();
      expect(draft).toEqual({ version: 6, data: { title: 'Annað' } });
      expect(await reopened()).toEqual(['unsure']);
    });

    it('a note decided by a form opened since is not written again by the one that was left', async () => {
      let answer!: (r: Result) => void;
      const a = controllerFor(vi.fn<Save>(() => new Promise((resolve) => (answer = resolve))), { left: leftStore(USER), initialVersion: 5, initialData: draft.data });
      a.schedule({ title: 'x' });
      a.dispose();
      expect(await reopened()).toEqual(['lost']);
      answer({ ok: false, code: 'error' });
      await pause(0);
      expect(leftStore(USER).read(ENTRY)).toEqual([]);
    });
  });

  it('a reload whose last save landed restores nothing: the draft holds what the tab kept', () => {
    const store = { read: () => ({ version: 3, data: { excerpt: 'Inngangur', title: 'Upphaf' } }), write: vi.fn(), clear: vi.fn() } satisfies UnsavedStore;
    const onRestore = vi.fn();
    const c = controllerFor(saveAnswering(), { store, onRestore, initialVersion: 4, initialData: STORED });
    c.start();
    expect([c.getSnapshot(), onRestore.mock.calls.length, store.clear.mock.calls.length]).toEqual([{ version: 4, state: 'idle' }, 0, 1]);
  });

  describe('a save whose answer never came', () => {
    const lost = (...then: Result[]) => {
      const queue = [...then];
      return vi.fn<Save>().mockRejectedValueOnce(new Error('network')).mockImplementation(async () => queue.shift() ?? { ok: false, code: 'error' });
    };

    it('had landed: the retry\'s refusal is no conflict, and what was typed since goes on top of it', async () => {
      const save = lost({ ok: false, code: 'version_conflict' }, { ok: true, version: 5 });
      const seen: string[] = [];
      const c = controllerFor(save, { loadLatest: async () => ({ ok: true, version: 4, data: { title: 'Mitt' } }) });
      c.subscribe(() => seen.push(c.getSnapshot().state));
      c.schedule({ title: 'Mitt' });
      await pause();
      expect(c.getSnapshot().state).toBe('error');
      c.schedule({ title: 'Mitt, meira' });
      await pause();
      expect(save).toHaveBeenLastCalledWith(ENTRY, 4, { title: 'Mitt, meira' });
      expect(c.getSnapshot()).toEqual({ version: 5, state: 'saved' });
      expect(seen).not.toContain('conflict');
    });

    it('is a conflict when the newer draft holds a copy that was thrown away', async () => {
      const store = { read: () => ({ version: 3, data: { title: 'Hent' } }), write: vi.fn(), clear: vi.fn() };
      const save = vi.fn<Save>(async (_id, version) => (version === 4 ? { ok: true, version: 5 } : { ok: false, code: 'version_conflict' }));
      const c = controllerFor(save, { store, initialData: { title: 'Upphaf' }, loadLatest: async () => ({ ok: true, version: 4, data: { title: 'Hent' } }) });
      c.start();
      c.discardRestored();
      c.schedule({ title: 'Annað' });
      await pause();
      await pause(0);
      expect([c.getSnapshot().state, save.mock.calls.length]).toEqual(['conflict', 1]);
    });

    it('leaves what the tab kept to the next form, when its page is older than what this tab has saved', async () => {
      const kept = { version: 4, data: { title: 'Upphaf' } };
      const store = { read: vi.fn(() => kept), write: vi.fn(), clear: vi.fn() };
      const left = { read: vi.fn(() => []), write: vi.fn(), clear: vi.fn() };
      const loadLatest = vi.fn(async () => ({ ok: true as const, version: 4, data: { title: 'Meira' } }));
      // The copy holds what this old page shows, which is not what the draft holds: it is not to be taken for landed.
      const c = new AutosaveController({ entryId: ENTRY, initialVersion: 3, initialData: { title: 'Upphaf' }, save: vi.fn<Save>(), store, left, loadLatest, outOfDate: () => true });
      c.start();
      c.dispose();
      await pause();
      expect([store.read, store.write, store.clear, left.read, left.write, left.clear, loadLatest].map((one) => one.mock.calls.length)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    });

    it('had landed, with nothing typed since: it is saved, and nothing is sent again', async () => {
      const save = lost({ ok: false, code: 'version_conflict' });
      const c = controllerFor(save, { loadLatest: async () => ({ ok: true, version: 4, data: { title: 'Mitt' } }) });
      c.schedule({ title: 'Mitt' });
      await pause();
      c.retry();
      await pause(0);
      expect([c.getSnapshot(), c.pendingData(), save.mock.calls.length]).toEqual([{ version: 4, state: 'saved' }, null, 2]);
    });

    it.each([
      ['a colleague\'s text', { version: 4, data: { title: 'Þeirra' } }],
      ['a later version, though it holds the same', { version: 5, data: { title: 'Mitt' } }],
    ])('is a conflict as ever when the newer draft is %s', async (_name, theirs) => {
      const c = controllerFor(lost({ ok: false, code: 'version_conflict' }), { loadLatest: async () => ({ ok: true, ...theirs }) });
      c.schedule({ title: 'Mitt' });
      await pause();
      c.retry();
      await pause(0);
      expect(c.getSnapshot()).toMatchObject({ version: 3, state: 'conflict', theirs: { status: 'ready', ...theirs } });
    });
  });
});

// WR-12: a form with no entry until something is written in it.
describe('a new entry', () => {
  const MADE = '00000000-0000-4000-8000-0000000000e9';
  const SLOT = 'new:t1:news';
  type Fresh = NonNullable<ConstructorParameters<typeof AutosaveController>[0]['fresh']>;
  const kept = () => {
    const copies = new Map<string, UnsavedCopy>();
    const store: UnsavedStore = { read: (id) => copies.get(id) ?? null, write: (id, copy) => void copies.set(id, copy), clear: (id) => void copies.delete(id) };
    return { copies, store };
  };
  const form = (o: { create?: Fresh['create']; exit?: Fresh['exit']; save?: Save } & Partial<Omit<ConstructorParameters<typeof AutosaveController>[0], 'exit'>> = {}) => {
    const { create, exit, save = saveAnswering(), ...extra } = o;
    const made = vi.fn<(id: string) => void>();
    const making = vi.fn<Fresh['create']>(create ?? (async () => ({ ok: true, version: 1, entryId: MADE })));
    const c = new AutosaveController({ entryId: null, fresh: { slot: SLOT, key: 'k1', create: making, exit, onMade: made }, initialVersion: 1, initialData: {}, save, ...extra });
    return { c, making, made, save };
  };

  it('untouched, nothing ever makes it: not \u2318S, hiding the tab, leaving, or publishing; and nothing is said to be saved', async () => {
    const { copies, store } = kept();
    const { c, making } = form({ store });
    c.start();
    c.saveNow();
    c.flushNow();
    c.leave();
    expect(await c.prepareToPublish()).toEqual({ ok: false });
    await expect(c.settle()).resolves.toBe(true);
    c.dispose();
    await pause();
    expect(making).not.toHaveBeenCalled();
    expect([c.getSnapshot(), c.unsettled(), copies.size]).toEqual([{ version: 1, state: 'idle' }, false, 0]);
  });

  it('is made once with what was written; from then on it is saved as any entry', async () => {
    const { copies, store } = kept();
    const { c, making, made, save } = form({ store, save: saveAnswering({ ok: true, version: 2 }) });
    c.schedule({ title: 'N' });
    expect(copies.get(SLOT)).toEqual({ version: 1, data: { title: 'N' }, creationKey: 'k1' });
    expect(c.getSnapshot()).toEqual({ version: 1, state: 'idle' });
    await pause();
    expect(making).toHaveBeenCalledExactlyOnceWith('k1', { title: 'N' });
    expect(made).toHaveBeenCalledExactlyOnceWith(MADE);
    expect(c.getSnapshot()).toEqual({ version: 1, state: 'saved', madeId: MADE });
    expect(copies.size).toBe(0);
    c.schedule({ title: 'Ný' });
    expect(copies.get(MADE)).toEqual({ version: 1, data: { title: 'Ný' } });
    await pause();
    expect(save).toHaveBeenCalledExactlyOnceWith(MADE, 1, { title: 'Ný' });
    expect(making).toHaveBeenCalledTimes(1);
  });

  it.each([[{}], [{ title: '' }], [{ title: undefined, tags: [], shown: false, body: null }]])('what was taken away again before the save (%o) makes nothing', async (empty) => {
    const { copies, store } = kept();
    const { c, making } = form({ store });
    c.schedule({ title: 'N' });
    await pause(500);
    c.schedule(empty);
    expect([c.unsettled(), copies.size]).toEqual([false, 0]);
    await pause();
    c.dispose();
    await pause();
    expect(making).not.toHaveBeenCalled();
  });

  it.each([[{ shown: true }], [{ count: 0 }], [{ tags: ['a'] }]])('any choice makes it, not only a text: %o', async (data) => {
    const { c, making } = form();
    c.schedule(data);
    await pause();
    expect(making).toHaveBeenCalledExactlyOnceWith('k1', data);
  });

  it('typed while it is being made: one create, then a save into it, also when all was taken away again', async () => {
    let answer!: (r: Result) => void;
    const { c, making, save } = form({ create: () => new Promise((resolve) => (answer = resolve)), save: saveAnswering({ ok: true, version: 2 }) });
    c.schedule({ title: 'N' });
    await pause();
    c.schedule({});
    c.flushNow();
    await pause();
    expect(making).toHaveBeenCalledTimes(1);
    answer({ ok: true, version: 1, entryId: MADE });
    await pause();
    expect(save).toHaveBeenCalledExactlyOnceWith(MADE, 1, {});
  });

  it('\u201eBirta\u201c makes it at once and answers which entry to publish', async () => {
    const { c, making } = form();
    c.schedule({ title: 'N' });
    expect(await c.prepareToPublish()).toMatchObject({ ok: true, version: 1, entryId: MADE });
    expect(making).toHaveBeenCalledTimes(1);
  });

  it('a create that fails or loses its answer is tried again with the same key, and never says saved', async () => {
    const answers: (() => Promise<Result>)[] = [async () => ({ ok: false, code: 'error' }), () => Promise.reject(new Error('network')), async () => ({ ok: false, code: 'made', entryId: MADE })];
    const { c, making, save } = form({ create: () => answers.shift()!(), save: saveAnswering({ ok: true, version: 2 }) });
    c.schedule({ title: 'N' });
    await pause();
    expect(c.getSnapshot()).toEqual({ version: 1, state: 'error' });
    c.retry();
    await pause(0);
    expect(c.getSnapshot().state).toBe('error');
    // It may be there: what is taken away now is taken out of it, not forgotten.
    c.schedule({});
    expect(c.unsettled()).toBe(true);
    await pause();
    expect(making.mock.calls.map(([key]) => key)).toEqual(['k1', 'k1', 'k1']);
    // It was there: this one is saved into it as any save, and only then is anything said to be saved.
    expect(save).toHaveBeenCalledExactlyOnceWith(MADE, 1, {});
    expect(c.getSnapshot()).toEqual({ version: 2, state: 'saved', madeId: MADE });
  });

  it('the page read again offers what was not saved, with the key it was first sent with; given up, the form has its own', async () => {
    const { copies, store } = kept();
    copies.set(SLOT, { version: 1, data: { title: 'Fyrr' }, creationKey: 'k0' });
    const restored = vi.fn();
    const first = form({ store, onRestore: restored });
    first.c.start();
    expect(first.c.getSnapshot().state).toBe('restored');
    expect(restored).toHaveBeenCalledWith({ title: 'Fyrr' });
    first.c.saveRestored();
    await pause(0);
    expect(first.making).toHaveBeenCalledExactlyOnceWith('k0', { title: 'Fyrr' });
    copies.set(SLOT, { version: 1, data: { title: 'Fyrr' }, creationKey: 'k0' });
    const second = form({ store });
    second.c.start();
    second.c.discardRestored();
    expect(copies.size).toBe(0);
    second.c.schedule({ title: 'Annað' });
    await pause();
    expect(second.making).toHaveBeenCalledExactlyOnceWith('k1', { title: 'Annað' });
  });

  it('\u201eBirta\u201c after a create whose answer was lost: one press saves into the entry there is, and publishes that', async () => {
    const answers: (() => Promise<Result>)[] = [() => Promise.reject(new Error('network')), async () => ({ ok: false, code: 'made', entryId: MADE })];
    const { c, save } = form({ create: () => answers.shift()!(), save: saveAnswering({ ok: true, version: 2 }) });
    c.schedule({ title: 'N' });
    await pause();
    expect(c.getSnapshot().state).toBe('error');
    expect(await c.prepareToPublish()).toMatchObject({ ok: true, version: 2, entryId: MADE });
    expect(save).toHaveBeenCalledExactlyOnceWith(MADE, 1, { title: 'N' });
  });

  it('a save refused because the entry was there already, and changed since, is a conflict in that entry', async () => {
    const loadLatest = vi.fn(async () => ({ ok: true as const, version: 3, data: { title: 'Þeirra' } }));
    const { c, made } = form({ create: async () => ({ ok: false, code: 'made', entryId: MADE }), save: saveAnswering({ ok: false, code: 'version_conflict' }), loadLatest });
    c.schedule({ title: 'Mín' });
    await pause();
    expect(made).toHaveBeenCalledWith(MADE);
    expect(loadLatest).toHaveBeenCalledWith(MADE);
    expect(c.getSnapshot()).toMatchObject({ state: 'conflict', madeId: MADE, theirs: { status: 'ready', version: 3 } });
  });

  it('left before the save, it is made then, and the page left is told nothing', async () => {
    const { copies, store } = kept();
    const { c, making, made } = form({ store });
    c.schedule({ title: 'N' });
    c.dispose();
    await pause(0);
    expect(making).toHaveBeenCalledTimes(1);
    expect(made).not.toHaveBeenCalled();
    expect(copies.size).toBe(0);
  });

  it('the tab closed: the create goes in the request that outlives it, beside none on its way, and leaves no mark', async () => {
    const left: LeftStore = { read: () => [], write: vi.fn(), clear: vi.fn() };
    const exit = vi.fn<NonNullable<Fresh['exit']>>(() => new Promise(() => undefined));
    const { c, making } = form({ exit, left });
    c.schedule({ title: 'N' });
    c.leave();
    c.leave();
    expect(exit).toHaveBeenCalledExactlyOnceWith('k1', { title: 'N' });
    expect(making).not.toHaveBeenCalled();
    expect(left.write).not.toHaveBeenCalled();
  });

  it('left while it is made, with more typed: from then on it has an entry to note that on, until it is saved', async () => {
    const answers: ((r: Result) => void)[] = [];
    const wait = () => new Promise<Result>((resolve) => answers.push(resolve));
    const left: LeftStore = { read: () => [], write: vi.fn(), clear: vi.fn() };
    const { c } = form({ create: wait, save: wait, left });
    c.schedule({ title: 'N' });
    await pause();
    c.schedule({ title: 'Ný' });
    c.dispose();
    expect(left.write).not.toHaveBeenCalled();
    answers.shift()!({ ok: true, version: 1, entryId: MADE });
    await pause(0);
    expect(left.write).toHaveBeenLastCalledWith(MADE, expect.objectContaining({ base: 1, digest: digestOf({ title: 'Ný' }) }));
    answers.shift()!({ ok: true, version: 2 });
    await pause(0);
    expect(left.clear).toHaveBeenLastCalledWith(MADE, expect.any(String));
  });

  it('made by an earlier try and left before anything is answered ok: noted with no version, for what the entry holds is not known', async () => {
    const left: LeftStore = { read: () => [], write: vi.fn(), clear: vi.fn() };
    const { c } = form({ create: async () => ({ ok: false, code: 'made', entryId: MADE }), save: () => new Promise(() => undefined), left });
    c.schedule({ title: 'N' });
    await pause();
    c.schedule({ title: 'Ný' });
    c.leave();
    expect(left.write).toHaveBeenLastCalledWith(MADE, expect.objectContaining({ base: null, digest: digestOf({ title: 'Ný' }) }));
  });

  it('a create answered with a failure may have made it: what is taken away then is taken out of it, not forgotten', async () => {
    const answers: Result[] = [{ ok: false, code: 'error' }, { ok: false, code: 'made', entryId: MADE }];
    const { c, save } = form({ create: async () => answers.shift()!, save: saveAnswering({ ok: true, version: 2 }) });
    c.schedule({ title: 'N' });
    await pause();
    expect(c.getSnapshot().state).toBe('error');
    c.schedule({ title: '' });
    expect(c.unsettled()).toBe(true);
    await pause();
    expect(save).toHaveBeenCalledExactlyOnceWith(MADE, 1, { title: '' });
    expect(c.getSnapshot()).toEqual({ version: 2, state: 'saved', madeId: MADE });
  });

  it('signed out while it is being made: nothing is kept and the form is not moved to it', async () => {
    let answer!: (r: Result) => void;
    const { copies, store } = kept();
    const { c, made } = form({ store, create: () => new Promise((resolve) => (answer = resolve)) });
    c.schedule({ title: 'N' });
    await pause();
    c.close();
    answer({ ok: true, version: 1, entryId: MADE });
    await pause(0);
    expect(made).not.toHaveBeenCalled();
    expect([c.getSnapshot().state, copies.size]).toEqual(['signed_out', 0]);
  });
});

// @vitest-environment jsdom
// Reloads in every order against the save that the page sent as it was left (spec §5.5, "After a reload"): it
// lands before the new page is read, or after it, with its answer heard by the old page or not, or once the new
// page is open, or never. The rule, whatever the order:
//
//   1. Nothing saved goes missing: a save takes no words out of the draft that its form did not show, unless the
//      editor chose so (a conflict's „Halda minni útgáfu“, a copy thrown away).
//   2. An editor alone on an entry is never told of somebody else's version, unless they threw a copy away, or typed
//      on in an offered copy and reloaded again before choosing (the copy no longer says what was sent).
//   3. What was typed is in the draft, or on the screen.
//
// Every save but the one sent as the page is left is answered at once, so the orders in which another is on its way
// then are not tried: the copy then holds more than was sent, and rule 2 does not hold (§5.5, "What is left").
// The page's own part, that an older one is read again, is imitated here; reload-form.test.tsx has the real one.
//
// Each word typed is a word of its own, added to what the form shows. The sequences are the same each run. For
// more of them, after a change to how a form opens, saves or is left: RELOAD_SEARCH=100000.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AutosaveController } from '../autosave';
import { lastSeenVersion, noteSavedVersion, recallSavedVersion } from '../seen-versions';
import type { UnsavedCopy, UnsavedStore } from '../unsaved';

type Doc = { title: string };
type Landing = 'before' | 'heard' | 'unheard' | 'late' | 'never';
const words = (doc: Record<string, unknown>) => String(doc.title).split(' ');

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

let entries = 0;

function world() {
  const entry = `entry-${(entries += 1)}`; // the versions a tab has seen are kept by entry
  let draft: { version: number; data: Doc } = { version: 5, data: { title: 'w0' } };
  let page = draft;
  let shown = draft.data;
  let typed = 0;
  let colleague = false;
  let typedOnOffer = false;
  let offeredTwice = false;
  const thrown = new Set<string>();
  const mine = new Set<string>();
  const wrong: string[] = [];
  const seen = { conflicts: 0, offered: 0, readAgain: 0 };
  const copies = new Map<string, UnsavedCopy>();
  const store: UnsavedStore = { read: (id) => copies.get(id) ?? null, write: (id, copy) => void copies.set(id, copy), clear: (id) => void copies.delete(id) };
  let landing: Landing = 'before';
  let late: (() => void) | null = null;
  /** The save on its way as the page is left: called at the moment it reaches the server. `heard`: the page is still there for the answer. */
  let reach: ((heard: boolean) => void) | null = null;
  let c!: AutosaveController;

  /** The database's own rule: only over the version named. */
  const write = (version: number, data: Doc, over: boolean) => {
    if (version !== draft.version) return { ok: false as const, code: 'version_conflict' as const };
    const gone = words(draft.data).filter((word) => !words(data).includes(word) && !thrown.has(word));
    if (gone.length > 0 && !over) wrong.push(`overwrote ${gone.join(',')}`);
    if (over) for (const word of gone) thrown.add(word);
    draft = { version: version + 1, data };
    return { ok: true as const, version: draft.version };
  };
  const heard = (result: ReturnType<typeof write>) => {
    if (result.ok) noteSavedVersion(entry, result.version);
    return result;
  };
  const open = () => {
    const opened = page;
    shown = page.data;
    c = new AutosaveController({
      entryId: entry,
      initialVersion: page.version,
      initialData: page.data,
      store,
      loadLatest: async () => ({ ok: true, ...draft }),
      outOfDate: () => opened.version < lastSeenVersion(entry),
      onRestore: (data) => void (shown = data as Doc),
      save: async (_id, version, data, over) => heard(write(version, data as Doc, over === true)),
      exit: (_id, version, { set }, over) => new Promise((resolve) => {
          reach = (stillThere) => {
            const result = write(version, { ...draft.data, ...(set as Partial<Doc>) }, over === true);
            if (stillThere) resolve(heard(result));
          };
        }),
    });
    c.subscribe(() => {
      if (c.getSnapshot().state === 'conflict' && !colleague && thrown.size === 0 && !offeredTwice) wrong.push('a conflict with oneself');
    });
    c.start();
  };
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const steps = {
    type: () => {
      if (c.getSnapshot().state === 'restored') typedOnOffer = true;
      typed += 1;
      mine.add(`m${typed}`);
      shown = { title: `${shown.title} m${typed}` };
      c.schedule(shown);
    },
    pause: () => vi.advanceTimersByTimeAsync(1500),
    before: () => void (landing = 'before'),
    heard: () => void (landing = 'heard'),
    unheard: () => void (landing = 'unheard'),
    late: () => void (landing = 'late'),
    never: () => void (landing = 'never'),
    lands: () => {
      late?.();
      late = null;
    },
    reload: async () => {
      late?.();
      late = null;
      reach = null;
      c.leave();
      const send = reach as ((heard: boolean) => void) | null;
      page = draft;
      if (landing === 'before' || landing === 'heard') {
        send?.(true);
        await settle();
        if (landing === 'before') page = draft;
      } else if (landing === 'unheard') send?.(false);
      else if (landing === 'late') late = () => send?.(false);
      // The old page is gone. What it kept in the tab stays.
      const kept = copies.get(entry);
      c.close();
      if (kept) copies.set(entry, kept);
      // As the page opens (form/CurrentEntryForm.tsx): one older than this tab has saved is read again.
      if (page.version < recallSavedVersion(entry)) {
        seen.readAgain += 1;
        open(); // it was there for a moment, and is put aside
        c.dispose();
        page = draft;
      }
      open();
      if (c.getSnapshot().state !== 'restored') typedOnOffer = false;
      else seen.offered += 1;
      if (typedOnOffer) offeredTwice = true;
    },
    saveOffered: () => c.saveRestored(),
    throwAway: () => {
      if (c.getSnapshot().state !== 'restored') return;
      for (const word of words(shown)) if (word !== 'w0') thrown.add(word);
      c.discardRestored();
      shown = page.data;
    },
    colleague: () => {
      colleague = true;
      typed += 1;
      draft = { version: draft.version + 1, data: { title: `${draft.data.title} c${typed}` } };
    },
    keepMine: () => c.keepMine(),
    takeTheirs: () => {
      const theirs = c.takeTheirs() as Doc | null;
      if (theirs === null) return;
      for (const word of words(shown)) if (!words(theirs).includes(word)) thrown.add(word);
      shown = theirs;
    },
  };
  open();
  return {
    run: async (names: readonly Step[]) => {
      for (const name of names) {
        await steps[name]();
        await settle();
        if (c.getSnapshot().state === 'conflict') seen.conflicts += 1;
      }
      steps.lands();
      await vi.advanceTimersByTimeAsync(3000);
      const there = new Set([...words(draft.data), ...words(shown)]);
      const lost = [...mine].filter((word) => !there.has(word) && !thrown.has(word));
      if (lost.length > 0) wrong.push(`lost ${lost.join(',')}`);
      return { wrong, seen };
    },
  };
}
type Step = 'type' | 'pause' | Landing | 'lands' | 'reload' | 'saveOffered' | 'throwAway' | 'colleague' | 'keepMine' | 'takeTheirs';

const ALONE: Step[] = ['type', 'type', 'pause', 'before', 'heard', 'unheard', 'late', 'never', 'lands', 'reload', 'reload', 'saveOffered'];
const ALL: Step[] = [...ALONE, 'throwAway', 'colleague', 'keepMine', 'takeTheirs'];
const RUNS = Number(process.env.RELOAD_SEARCH ?? 2000);

it.each([
  ['alone', ALONE],
  ['with colleagues and copies thrown away', ALL],
] as const)('a reload loses nothing, overwrites nothing and makes up no conflict: %s', async (name, steps) => {
  let seed = 7;
  const next = (n: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >>> 8) % n;
  const wrong: string[] = [];
  const total = { conflicts: 0, offered: 0, readAgain: 0 };
  for (let i = 0; i < RUNS; i += 1) {
    sessionStorage.clear();
    const names = Array.from({ length: 5 + next(9) }, () => steps[next(steps.length)]!);
    const found = await world().run(names);
    for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += found.seen[key];
    if (found.wrong.length > 0) wrong.push(`${names.join(' ')}: ${found.wrong[0]}`);
  }
  if (RUNS > 2000) console.log(name, { runs: RUNS, ...total, wrong: wrong.length });
  expect(wrong.sort((a, b) => a.length - b.length).slice(0, 5)).toEqual([]);
  // The orders that matter did come up.
  expect(total.readAgain).toBeGreaterThan(RUNS / 50);
  expect(total.offered).toBeGreaterThan(RUNS / 50);
  if (name !== 'alone') expect(total.conflicts).toBeGreaterThan(RUNS / 50);
}, 600_000);

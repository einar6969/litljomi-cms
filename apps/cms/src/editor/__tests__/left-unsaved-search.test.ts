// @vitest-environment jsdom
// Random visits to one entry: typing, saves that fail, land unanswered or meet a lost session, reloads, a
// deploy, colleagues. Whatever happens, the next visit never says that a text was lost which the draft holds,
// also when the server left out a key the type does not define. The sequences are the same each run. For more
// of them, after a change to what is noted: LEFT_SEARCH=100000.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getModule } from '@/modules/registry';
import { AutosaveController } from '../autosave';
import { sameValue } from '../form/conflict';
import { LEFT_WAIT_MS, leftStore, type LeftStore } from '../left-unsaved';
import type { UnsavedCopy, UnsavedStore } from '../unsaved';

type Doc = Record<string, unknown>;
const USER = '00000000-0000-4000-8000-0000000000b1';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const type = getModule('demo')!.types.find((one) => one.name === 'event')!;
/** What the server stores of a document. */
const strip = (data: unknown) => type.draftValidator().parse(data) as Doc;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function world(start: Doc) {
  localStorage.clear();
  let draft = { version: 5, data: start };
  let how: 'ok' | 'dropped' | 'answerLost' | 'auth' = 'ok';
  let schemaVersion = 1;
  let typed = start;
  const copies = new Map<string, UnsavedCopy>();
  const store: UnsavedStore = { read: (id) => copies.get(id) ?? null, write: (id, copy) => void copies.set(id, copy), clear: (id) => void copies.delete(id) };
  // What each note is of, by when it was made: the note itself does not say.
  const texts = new Map<string, Doc>();
  const notes = leftStore(USER);
  const left: LeftStore = { ...notes, write: (id, note) => (texts.set(note.at, typed), notes.write(id, note)) };
  const found = { lost: 0, wrong: false };
  let c!: AutosaveController;
  const open = () => {
    typed = draft.data;
    c = new AutosaveController({
      entryId: ENTRY,
      initialVersion: draft.version,
      initialData: draft.data,
      left,
      store,
      schemaVersion,
      loadLatest: async () => ({ ok: true, ...draft }),
      onRestore: (data) => void (typed = data),
      onLeftUnsaved: (said) => {
        for (const { at, lost } of said) {
          if (!lost) continue;
          found.lost += 1;
          if (texts.has(at) && sameValue(strip(texts.get(at)), strip(draft.data))) found.wrong = true;
        }
      },
      save: async (_id, version, data) => {
        if (how === 'dropped') throw new Error('network');
        if (how === 'auth') return { ok: false, code: 'auth' };
        if (version !== draft.version) return { ok: false, code: 'version_conflict' };
        draft = { version: version + 1, data: strip(data) };
        if (how === 'answerLost') throw new Error('network');
        return { ok: true, version: draft.version };
      },
    });
    c.start();
  };
  const type_ = (title: string) => c.schedule((typed = { ...typed, title }));
  const others = (title: string) => (draft = { version: draft.version + 1, data: { title } });
  const again = async (wait: number) => {
    c.leave();
    await vi.advanceTimersByTimeAsync(wait);
    open();
  };
  const steps = {
    a: () => type_('A'),
    b: () => type_('B'),
    pause: () => vi.advanceTimersByTimeAsync(1500),
    ok: () => (how = 'ok'),
    dropped: () => (how = 'dropped'),
    answerLost: () => (how = 'answerLost'),
    auth: () => (how = 'auth'),
    colleague: () => others('C'),
    colleagueA: () => others('A'),
    retry: () => c.retry(),
    keepMine: () => c.keepMine(),
    takeTheirs: () => void (typed = c.takeTheirs() ?? typed),
    saveRestored: () => c.saveRestored(),
    reload: () => again(0),
    reloadLater: () => again(LEFT_WAIT_MS),
    deploy: () => ((schemaVersion += 1), again(LEFT_WAIT_MS)),
    close: () => (copies.clear(), again(LEFT_WAIT_MS)),
  };
  open();
  return async (names: readonly (keyof typeof steps)[]) => {
    for (const name of names) {
      await steps[name]();
      await vi.advanceTimersByTimeAsync(0);
    }
    return found;
  };
}
type Step = Parameters<ReturnType<typeof world>>[0][number];

const FEW: Step[] = ['a', 'b', 'pause', 'ok', 'auth', 'dropped', 'answerLost', 'reload', 'saveRestored', 'colleagueA', 'retry', 'keepMine'];
const ALL: Step[] = [...FEW, 'colleague', 'takeTheirs', 'reloadLater', 'deploy', 'close'];
const RUNS = Number(process.env.LEFT_SEARCH ?? 1500);

it.each([
  ['a key the type does not define', { title: 'Upphaf', gone: 'x' }, FEW, 5],
  ['a key the type does not define, every step', { title: 'Upphaf', gone: 'x' }, ALL, 5],
  ['only its own keys', { title: 'Upphaf' }, ALL, 5],
])('no text the draft holds is called lost: %s', async (_name, start, steps, from) => {
  let seed = from;
  const next = (n: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >>> 8) % n;
  const wrong: string[] = [];
  let lost = 0;
  for (let i = 0; i < RUNS; i += 1) {
    const names: Step[] = [...Array.from({ length: 4 + next(8) }, () => steps[next(steps.length)]!), 'close'];
    const found = await world(start)(names);
    lost += found.lost;
    if (found.wrong) wrong.push(names.join(' '));
  }
  if (RUNS > 1500) console.log(_name, { runs: RUNS, lost, wrong: wrong.length });
  expect(wrong).toEqual([]);
  // It does say it, where it is so.
  expect(lost).toBeGreaterThan(RUNS / 50);
}, 600_000);

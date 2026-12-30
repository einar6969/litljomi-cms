import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { randomId } from '@/lib/random-id';
import type { loadDraftAction, SaveDraftResult } from '@/app/(editor)/t/[tenant]/actions';
import { changeOf, type ExitCreate, type ExitSave } from './exit-save';
import { digestOf, sameValue } from './form/conflict';
import { isEmpty } from './form/version-refs';
import { decideLeft, type LeftSaid, type LeftStore } from './left-unsaved';
import type { UnsavedCopy, UnsavedStore } from './unsaved';

/**
 * `outdated`: the type has changed since the form was opened (a deploy), so nothing can be saved from it any more.
 * `locked`: nor here, for somebody has set a time for the draft to be published since (§6.1).
 */
export type AutosaveState = 'idle' | 'saving' | 'saved' | 'conflict' | 'signed_out' | 'error' | 'restored' | 'outdated' | 'locked';

/**
 * One save of the entry's draft: `saveDraftAction` with the form's user bound to it. `over`: the editor
 * chose „Halda minni útgáfu“ over the version named, so the draft it replaces is kept (§5.5).
 */
export type SaveDraft = (entryId: string, expectedVersion: number, data: unknown, over?: true) => Promise<SaveDraftResult>;

/** The first save of a form that has no entry yet (WR-12): `createDraftAction`, which makes the entry once for each key. */
export type CreateDraft = (key: string, data: unknown) => Promise<SaveDraftResult>;

/** A form that has no entry until something is written in it. */
export type NewEntry = {
  /** Where the tab keeps the copy of what is not saved yet (`newSlot`), in place of an entry's id. */
  slot: string;
  /** The form's own random key: however often the create is sent, it makes one entry. */
  key: string;
  create: CreateDraft;
  /** The same in a request that outlives the page; null when it can't be sent so. */
  exit?: ExitCreate;
  /** The entry is there. Not called for a form that is no longer on the screen. */
  onMade?: (entryId: string) => void;
};

export type AutosaveOptions = {
  /** Null: there is no entry yet, and `fresh` says how the first save makes it. */
  entryId: string | null;
  fresh?: NewEntry;
  initialVersion: number;
  save: SaveDraft;
  debounceMs?: number;
  /**
   * Asked when a save throws instead of answering (a redirect to the sign-in page, a network
   * failure), and before `resume()` saves: false means the session is gone or belongs to another
   * user, so the editor is told to sign in again.
   */
  sessionIsValid?: () => Promise<boolean>;
  /** Reads the newer version after a conflict (M2-11), so the editor can compare and choose. */
  loadLatest?: typeof loadDraftAction;
  /**
   * The tab's copy of the unsaved changes (M2-17): written while a change waits to be saved,
   * removed once it is saved. A copy found when the form starts (the tab was reloaded while signed
   * out) is given to `onRestore` and waits in the `restored` state: nothing is saved until the
   * editor chooses `saveRestored()`, which saves it at the version it was made on, so a newer draft
   * meets M2-11's conflict flow instead of being overwritten, or `discardRestored()`.
   */
  store?: UnsavedStore;
  /** The type's version the form was rendered with: the tab's copy says it, and a copy of another is not restored. */
  schemaVersion?: number;
  /** Shows a restored copy's data in the form. */
  onRestore?: (data: Record<string, unknown>) => void;
  /** The document the draft holds at `initialVersion`: what `exit` says the changes from. */
  initialData?: Record<string, unknown>;
  /**
   * The save of a tab that is hidden or closed (WR-13): only what changed, in a request that outlives the
   * page. It answers null when it can't carry it, and `save` is used, as it is without one.
   */
  exit?: ExitSave;
  /** Where the browser notes that the page was left with something unsaved (left-unsaved.ts), said at the next visit. */
  left?: LeftStore;
  /** At the next visit: what was typed last did not land when a page was left, or it is not known whether it did. Said once. */
  onLeftUnsaved?: (said: LeftSaid[]) => void;
  /**
   * Whether the page this form opened on is older than a draft this tab has saved. Such a form is put aside at once
   * for one on a new reading (form/CurrentEntryForm.tsx), and leaves what the tab kept for that one to start on.
   */
  outOfDate?: () => boolean;
};

/** The newer version a conflict met, while the state is `conflict` and `loadLatest` is given. */
export type TheirVersion =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; version: number; data: Record<string, unknown> };

/** `madeId`: the entry this form made (`fresh`). */
export type AutosaveSnapshot = { version: number; state: AutosaveState; theirs?: TheirVersion; madeId?: string };

export const DEFAULT_DEBOUNCE_MS = 1500;

/**
 * How long `prepareToPublish()` holds later edits back at most, should the publish request not be
 * decided sooner (the worker is slow or down): after it, saves go on and may supersede the request.
 */
export const PUBLISH_HOLD_MS = 30_000;

const isDocument = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Nothing was written in it: no value, or only empty ones and a yes/no that says no. No entry is made of it. */
const holdsNothing = (data: unknown): boolean => isDocument(data) && Object.values(data).every((value) => isEmpty(value) || value === false);

/** What `prepareToPublish()` answers: the saved version to publish, or that nothing may be sent. */
export type PublishPreparation = { ok: true; version: number; entryId: string; release: () => void } | { ok: false };

/** While signed out, how often the form checks whether the editor has signed in again (M2-17). */
export const RESUME_POLL_MS = 5000;

/**
 * The autosave state machine, without React. One save is in flight at a time; edits during a save
 * are sent after it, with the version it returned. The latest data stays pending until a save of
 * it succeeds: a conflict, a lost session or an error never discards it (spec §5.5), and an edit
 * after any of them is tried again except after a conflict. A conflict reads the newer version and
 * waits for the editor's choice (M2-11): `keepMine()` saves the pending data on top of it,
 * `takeTheirs()` drops the pending data and continues from it. Nothing is discarded otherwise.
 * The pending data is also kept in the tab's store (M2-17), and `resume()` saves it once the
 * editor has signed in again after the session expired. `close()` (sign-out) drops the pending
 * data and the copy for good: the controller saves and stores nothing afterwards, not even when a
 * save that was in flight answers.
 *
 * Publishing (2026-12-11): `prepareToPublish()` saves what is pending or waits for the save in
 * flight, and answers the version the server acknowledged, or refuses when that save fails. From
 * then on later edits are held: kept pending and in the tab's store, but not sent, until the
 * returned `release()` (the publish request was decided) or PUBLISH_HOLD_MS. A save during the
 * commit would make the worker supersede the request (§6.2), so the version published is the one
 * the editor saw when they pressed Publish, and their later edits become the next draft.
 *
 * Leaving (WR-13): `flushNow()` sends what waits for the debounce at once, when the tab is hidden or
 * about to be left, and `leave()` when it is; both in a request that outlives the page (`exit`), which is a
 * save like any other here: one at a time, at the version the last one returned, its answer taken when the
 * page lives on. `unsettled()` says whether anything typed is not yet saved, which is when the browser is
 * asked to warn before the tab closes. `saveNow()` is the editor's own ⌘S (WR-14). None of them starts a
 * second save beside one in flight, or decides a conflict or a restored copy. Edits held for a publish
 * request are sent by `leave()` alone, as `dispose()` sends them. What is then not known to be saved is noted
 * (`left`, `note`), also when the form is left inside the CMS (`dispose()`), and the note goes when that save
 * lands. The note is this form's: no other form of the entry takes it away by saving. `start()` decides the
 * notes there are at the next visit, on the draft as it is read then, and says what is known (`sayLeft`): that it
 * is lost only when the draft is still at the version this form last knew (`base`; the invariant is `decideLeft`'s).
 *
 * A save whose answer never came may have landed (a phone that put the page to sleep, a network that
 * dropped). The retry is then refused at the old version, and it is no conflict: when the newer draft is the
 * next version and holds exactly what that save sent, it is this form's own (`landedUnseen`). A copy the tab kept
 * counts as such a save: the page that kept it may have sent it as it was left.
 *
 * A form with no entry yet (`fresh`, WR-12; spec §5.5): the first save makes the entry, with what was
 * written, and from its answer on this is any other form. While nothing is written nothing is sent, and what
 * was written and taken away again before the first save makes nothing. One save at a time holds for the create
 * too, and its key goes with every try, also from the tab's copy, so a create whose answer was lost is not a
 * second entry: the server answers the first with nothing written (`made`), and this save goes into it, at
 * version 1 by the version rule. So a try that was held up on the way never puts its older text over a later one.
 */
export class AutosaveController {
  private snapshot: AutosaveSnapshot;
  private pending: { data: unknown } | null = null;
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private rerun = false;
  private disposed = false;
  private loadSeq = 0;
  private restoreChecked = false;
  private resuming = false;
  private closed = false;
  /**
   * „Halda minni útgáfu“ was chosen and no save has landed since: what is saved next goes over somebody
   * else's version, and says so. It survives a failed save, a lost session and a reload (the tab's copy
   * carries it); only a save that lands or giving up what is pending ends it.
   */
  private over = false;
  /** The document the draft holds at the snapshot's version, as far as this form knows; null: not known. */
  private stored: Record<string, unknown> | null;
  /**
   * The last draft version this form knows the server held, with its content in `stored`: its page's, or its own
   * last answered save's. Null when it knows none, and for a restored copy, whose text was not made from `stored`,
   * until a save of it is answered. An unanswered save changes neither, nor does being shown a newer version.
   */
  private base: number | null;
  /** Digests of what was sent since `stored` and may have landed, or may still: not answered yet, not at all, or with a failure. */
  private readonly loose = new Set<string>();
  /** The last save that threw instead of answering: it may have landed. */
  private unanswered: { version: number; data: unknown; seq: number } | null = null;
  /** The seq of the data the last successful save sent. */
  private savedSeq = 0;
  /** The save in flight, to wait for. */
  private running: Promise<void> | null = null;
  /** Later edits are held while a publish request is being decided (prepareToPublish). */
  private holdId = 0;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  /** Who waits for that hold to end (`settle`). */
  private holdWaiters: (() => void)[] = [];
  private readonly listeners = new Set<() => void>();
  /** Which form a note of what was left is of. */
  private readonly form: string = randomId();
  /** When the page or the form was left, until it comes back. */
  private leftAt: string | null = null;
  /** What was said of the notes. */
  private said: LeftSaid[] = [];
  /** This form has noted that something was left. */
  private noted = false;
  /** A create was answered with a failure, which may have come after the entry was made (a gateway's, say). */
  private createFailed = false;
  /** The entry, once there is one. */
  private id: string | null;
  /** The key the create carries: the form's own, or the one a restored copy was first sent with. */
  private key: string;

  constructor(private readonly o: AutosaveOptions) {
    this.id = o.entryId;
    this.key = o.fresh?.key ?? '';
    this.snapshot = { version: o.initialVersion, state: 'idle' };
    this.stored = o.initialData ?? null;
    this.base = o.entryId === null || this.stored === null ? null : o.initialVersion;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): AutosaveSnapshot => this.snapshot;

  /** Records the latest complete data and saves it once the edits pause. */
  schedule(data: unknown): void {
    if (this.closed) return;
    if (this.takenBack(data)) return;
    const first = this.pending === null;
    this.pending = { data };
    this.seq += 1;
    this.persist();
    // A restored copy is saved only when the editor chooses to (saveRestored): edits are kept until then.
    // Nor can anything be saved from an outdated form or into a locked draft: they stay on the screen, to be copied.
    if (this.snapshot.state === 'conflict' || this.snapshot.state === 'restored' || this.snapshot.state === 'outdated' || this.snapshot.state === 'locked') return;
    if (this.snapshot.state === 'saved') this.set({ state: 'idle' });
    // Something waits now though the snapshot is the same: who watches `unsettled()` is told.
    else if (first) this.notify();
    this.clearTimer();
    if (this.holdTimer !== null) return; // held for a publish: saved on release
    this.timer = setTimeout(() => void this.flush(), this.o.debounceMs ?? DEFAULT_DEBOUNCE_MS);
  }

  /**
   * With no entry yet, everything written was taken away again: nothing waits, and none is made. Not once a
   * create was sent that may have made one (on its way, its answer lost or a failure): then this is an edit of it.
   */
  private takenBack(data: unknown): boolean {
    const s = this.snapshot.state;
    if (this.id !== null || this.inFlight || this.unanswered !== null || this.createFailed || s === 'restored' || s === 'outdated' || s === 'locked' || !holdsNothing(data)) return false;
    this.clearTimer();
    this.pending = null;
    this.seq += 1;
    this.persist();
    this.set({ state: 'idle' });
    return true;
  }

  /** What the tab's copy is kept under. */
  private place(): string {
    return this.id ?? this.o.fresh?.slot ?? '';
  }

  /**
   * Saves the pending data now (after a lost session or an error). After a conflict it saves
   * nothing: it reads the newer version again if that failed.
   */
  retry(): void {
    if (this.closed || this.snapshot.state === 'restored' || this.snapshot.state === 'outdated' || this.snapshot.state === 'locked') return;
    if (this.snapshot.state === 'conflict') {
      if (this.snapshot.theirs?.status === 'failed') void this.loadTheirs();
      return;
    }
    this.clearTimer();
    void this.flush();
  }

  /** The data waiting to be saved, or null when everything is saved. */
  pendingData(): unknown {
    return this.pending?.data ?? null;
  }

  /**
   * Whether anything typed is not yet saved: data waiting (for the debounce, a publish request, a
   * retry or the editor's choice), or a save in flight. False after sign-out, which drops it for good.
   * Every change of it reaches `subscribe`'s listeners.
   */
  unsettled(): boolean {
    return !this.closed && (this.pending !== null || this.inFlight);
  }

  /**
   * The tab is hidden or about to be left (WR-13): what waits for the debounce is sent now. While a
   * save is in flight no second one starts: the edit goes as soon as that save answers, with the
   * version it returned, and if it fails the debounce tries as it would have. Nothing else is sent:
   * not edits held for a publish request (§5.5), which go on release, not after a conflict or for a
   * restored copy, which wait for the editor, and not a save that already failed, which waits for the
   * next edit or „Reyna aftur“.
   */
  flushNow(): void {
    this.flushWaiting(true);
  }

  /**
   * The page goes (`pagehide`), for good or into the browser's back cache: as `flushNow()`, and edits held
   * for a publish request go too, as they do when the form is left inside the CMS (§5.5). What is then
   * unsaved or on its way is noted for the next visit.
   */
  leave(): void {
    if (this.closed || this.disposed) return;
    if (this.holdTimer !== null && this.pending !== null && !this.inFlight) void this.flush(true, undefined, true);
    else this.flushNow();
    this.leftAt = new Date().toISOString();
    this.note();
  }

  /** The page came back from the browser's back cache: it holds what was unsaved, and will note it again if it goes. */
  returned(): void {
    this.leftAt = null;
    this.noted = false;
    if (this.id !== null) this.o.left?.clear(this.id, this.form);
  }

  /**
   * Once the page or the form was left: notes what is typed and not known to be saved, with the version this form
   * last knew. Nothing when what waits is what the draft held already (a letter typed and taken away), unless a
   * save of something else may land after it: then without a `base`, so that it is never called lost. Again as that
   * changes, while the page lives: until a form opened since has decided the note and taken it away. An entry not
   * made yet has no page to say it on; one that is made after the form was left has, for what was typed after.
   */
  private note(): void {
    const { left } = this.o;
    const { id, form, leftAt: at } = this;
    if (at === null || id === null || this.pending === null || this.closed || !left) return;
    if (this.noted && !left.read(id).some((note) => note.form === form)) return;
    const digest = digestOf(this.pending.data);
    const same = this.stored !== null && sameValue(this.pending.data, this.stored);
    if (same && ![...this.loose].some((sent) => sent !== digest)) {
      this.noted = false;
      left.clear(id, form);
      return;
    }
    this.noted = true;
    left.write(id, { form, base: same ? null : this.base, at, digest });
  }

  private flushWaiting(exit: boolean): void {
    // No timer: nothing waits for the debounce (and held edits never have one).
    if (this.closed || this.disposed || this.timer === null || this.holdTimer !== null) return;
    if (this.inFlight) {
      this.rerun = true;
      return;
    }
    this.clearTimer();
    void this.flush(false, undefined, exit);
  }

  /**
   * The editor asks for a save (⌘S, WR-14): what waits is sent now, and after an error or a lost
   * session what is kept is tried again. In a conflict or with a restored copy it does nothing: the
   * notice asks for a choice that a key must not make.
   */
  saveNow(): void {
    const s = this.snapshot.state;
    if (this.closed || s === 'conflict' || s === 'restored' || s === 'outdated' || s === 'locked') return;
    if ((s === 'error' || s === 'signed_out') && this.pending !== null && !this.inFlight) this.retry();
    else this.flushWaiting(false);
  }

  /** "Keep mine" (M2-11): a versioned save of the pending data on top of the newer version. */
  keepMine(): void {
    const theirs = this.snapshot.theirs;
    if (this.snapshot.state !== 'conflict' || theirs?.status !== 'ready') return;
    this.over = true;
    this.base = null;
    this.stored = theirs.data;
    this.loose.clear(); // sent over an older version: it lands no more
    this.set({ version: theirs.version, state: 'idle', theirs: undefined });
    this.persist();
    this.clearTimer();
    void this.flush();
  }

  /**
   * "Reload theirs" (M2-11): returns the newer version's data for the form to show, drops the
   * pending data and continues from that version. Null (and no change) before it is loaded.
   */
  takeTheirs(): Record<string, unknown> | null {
    const theirs = this.snapshot.theirs;
    if (this.snapshot.state !== 'conflict' || theirs?.status !== 'ready') return null;
    this.clearTimer();
    this.pending = null;
    this.over = false;
    this.base = theirs.version;
    this.stored = theirs.data;
    this.loose.clear();
    this.seq += 1;
    this.persist();
    this.set({ version: theirs.version, state: 'idle', theirs: undefined });
    return theirs.data;
  }

  /**
   * After a lost session (M2-17): if the editor has signed in again (in another tab, or on another
   * device through M1's cross-device sign-in), saves the pending data at the version it was made
   * on. A newer draft then meets M2-11's conflict flow. Does nothing while still signed out.
   */
  async resume(): Promise<void> {
    if (this.closed || this.snapshot.state !== 'signed_out' || this.resuming || !this.o.sessionIsValid) return;
    this.resuming = true;
    let valid: boolean;
    try {
      valid = await this.o.sessionIsValid();
    } catch {
      valid = false;
    } finally {
      this.resuming = false;
    }
    if (valid && this.snapshot.state === 'signed_out') this.retry();
  }

  /**
   * Called when the form mounts (and again if React remounts it in development). The first call
   * restores the tab's copy of unsaved changes, if there is one, into the `restored` state: the
   * form shows it and says so, and nothing is saved until the editor chooses.
   */
  start(): void {
    this.disposed = false;
    if (this.leftAt !== null) this.returned();
    if (this.restoreChecked || this.closed || this.o.outOfDate?.()) return;
    this.restoreChecked = true;
    const copy = this.o.store?.read(this.place()) ?? null;
    // Made in a form of another version of the type: it can be neither shown in this one nor saved.
    const unfit = copy !== null && copy.schemaVersion !== undefined && this.o.schemaVersion !== undefined && copy.schemaVersion !== this.o.schemaVersion;
    // The draft holds exactly this: the save sent as the page was left landed, and there is nothing to restore.
    const landed = copy !== null && this.o.initialData !== undefined && sameValue(copy.data, this.o.initialData);
    const offered = copy !== null && !unfit && !landed;
    void this.sayLeft(offered ? copy : null, unfit ? copy : null);
    if (copy === null) return;
    if (!offered) {
      this.o.store?.clear(this.place());
      return;
    }
    this.pending = { data: copy.data };
    this.over = copy.over === true;
    // The create may have been sent with this key before the page was read again.
    if (this.id === null && copy.creationKey !== undefined) this.key = copy.creationKey;
    if (copy.version !== this.o.initialVersion) this.stored = null;
    this.base = null;
    this.loose.add(digestOf(copy.data)); // the page before may have sent it
    this.seq += 1;
    // And its save may have landed with nobody there to hear it, or may still: then the draft that refuses this
    // form's save is its own (`landedUnseen`), and no conflict.
    if (this.id !== null) this.unanswered = { version: copy.version, data: copy.data, seq: this.seq };
    this.set({ version: copy.version, state: 'restored' });
    this.o.onRestore?.(copy.data);
  }

  /**
   * What the notes on this entry come to: said once, or not at all, or kept for the next visit while a save may
   * still be landing. They are decided on the draft as it is read now, once, and only when there is something to
   * decide: the page may be an old one that the browser kept, from before the save landed. When it can't be read
   * nothing is said, and the notes are kept. `offered`: the tab's copy, which this form shows and which speaks for
   * the note of the same text. `unfit`: a copy it can't show. With no note of it, it doesn't say when it was made
   * or what it was made from, so it is never called lost; when it can't be decided now it is noted for the next visit.
   */
  private async sayLeft(offered: UnsavedCopy | null, unfit: UnsavedCopy | null): Promise<void> {
    const { id } = this;
    const { left, loadLatest } = this.o;
    const at = new Date().toISOString();
    // From a new entry's form: the create that carried its key may have made an entry, which this page doesn't know.
    if (unfit?.creationKey !== undefined) this.say([{ at, lost: false }]);
    if (id === null || !loadLatest) return;
    const all = left?.read(id) ?? [];
    const own = offered === null || all.length === 0 ? null : digestOf(offered.data);
    for (const note of all) if (note.digest === own) left!.clear(id, note.form);
    const notes = all.filter((note) => note.digest !== own);
    const digest = unfit === null || unfit.creationKey !== undefined ? null : digestOf(unfit.data);
    const alone = digest === null || all.some((note) => note.digest === digest) ? null : digest;
    if (notes.length === 0 && alone === null) return;
    // Counted from before the read: a save that lands after it is not in what is read.
    const now = Date.now();
    let draft: Awaited<ReturnType<typeof loadLatest>> | null = null;
    try {
      draft = await loadLatest(id);
    } catch {
      // Not read: as an answer that says so.
    }
    if (this.closed) return;
    if (!draft?.ok || this.disposed) {
      if (alone !== null) left?.write(id, { form: randomId(), base: null, at, digest: alone });
      return;
    }
    const fresh = { version: draft.version, digest: digestOf(draft.data) };
    // Another form may have decided a note meanwhile, or the one it is of have learnt more: that one is not this one's to say.
    const still = left?.read(id) ?? [];
    const said: LeftSaid[] = alone === null || alone === fresh.digest ? [] : [{ at, lost: false }];
    for (const note of notes) {
      if (!still.some((one) => one.form === note.form && one.base === note.base && one.digest === note.digest)) continue;
      const verdict = decideLeft(note, fresh, now);
      if (verdict === 'wait') continue;
      left!.clear(id, note.form);
      if (verdict !== 'landed') said.push({ at: note.at, lost: verdict === 'lost' });
    }
    this.say(said);
  }

  /** Beside what was said before, as the form shows them all. */
  private say(more: LeftSaid[]): void {
    if (more.length === 0) return;
    this.said = [...this.said, ...more].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    this.o.onLeftUnsaved?.(this.said);
  }

  /** The editor chose to save a restored copy (with any edits since): saved at its version now. */
  saveRestored(): void {
    if (this.closed || this.snapshot.state !== 'restored') return;
    this.set({ state: 'idle' });
    this.clearTimer();
    void this.flush();
  }

  /**
   * The editor chose to drop a restored copy (with any edits since): the copy is removed and the
   * form goes back to the draft it loaded, at that draft's version. Nothing is saved.
   */
  discardRestored(): void {
    if (this.closed || this.snapshot.state !== 'restored') return;
    this.pending = null;
    this.unanswered = null; // thrown away: a draft that holds it is no longer this form's to go on from
    this.over = false;
    this.key = this.o.fresh?.key ?? '';
    this.stored = this.o.initialData ?? null;
    this.base = this.id === null || this.stored === null ? null : this.o.initialVersion;
    this.seq += 1;
    this.set({ version: this.o.initialVersion, state: 'idle' });
    this.persist();
  }

  /**
   * Sign-out (M2-17): drops the pending data and the tab's copy, and from now on saves and stores
   * nothing. A save already in flight may still reach the server, but its answer writes no copy.
   */
  close(): void {
    if (this.drop()) this.set({ state: 'signed_out', theirs: undefined });
  }

  /**
   * The entry went away under the form (it was moved to the trash) and the page is leaving for its
   * list: what waits is dropped with the tab's copy, nothing more is saved or stored, and leaving asks
   * nothing (`unsettled()`). The state stays as it is; nothing says „signed out“.
   */
  abandon(): void {
    if (this.drop()) this.notify();
  }

  /** Drops the pending data and the tab's copy for good; false when that was done already. */
  private drop(): boolean {
    if (this.closed) return false;
    this.closed = true;
    this.clearTimer();
    this.clearHoldTimer();
    this.holdId += 1;
    this.pending = null;
    this.seq += 1;
    this.rerun = false;
    this.o.store?.clear(this.place());
    if (this.id !== null) this.o.left?.clear(this.id, this.form);
    return true;
  }

  /**
   * Before a publish request: saves the pending data, or waits for the save in flight, and answers
   * the version the server acknowledged. Refuses (and holds nothing) if the state is a conflict, a
   * lost session, a restored copy or sign-out, or if that save does not succeed: the form's own
   * notice says why. Edits made while this saves are held, as are those after it answers, until
   * `release()` or PUBLISH_HOLD_MS. A save in flight at the click that fails is tried once more
   * with the data pending, as a debounced edit is; a second failure refuses. If the hold ends
   * before the save does (sign-out, unmount, PUBLISH_HOLD_MS), it refuses too.
   */
  async prepareToPublish(): Promise<PublishPreparation> {
    if (this.closed || this.blockedState()) return { ok: false };
    const id = ++this.holdId;
    this.clearTimer();
    this.clearHoldTimer();
    this.holdTimer = setTimeout(() => this.releaseHold(id), PUBLISH_HOLD_MS);
    const clicked = this.seq;
    // The document as the editor saw it when they pressed Publish. If a save is in flight, edits
    // typed after the click join the pending document; only this one is saved for the request.
    const atClick = this.pending;
    try {
      for (;;) {
        if (this.running) {
          await this.running;
          continue;
        }
        // A later prepare, or the hold ended meanwhile: later edits are no longer held back.
        if (id !== this.holdId || this.holdTimer === null) return { ok: false };
        if (this.closed || this.blockedState()) break;
        // Data from before the click not yet saved: save it now (with any edits since, as it is
        // one document). A failed save has already left its state.
        if (this.pending !== null && this.savedSeq < clicked) {
          const before = this.savedSeq;
          await this.flush(true, atClick === null ? undefined : { data: atClick.data, seq: clicked });
          if (this.savedSeq === before) break;
          continue;
        }
        if (this.id === null) break; // nothing is written, so there is nothing to publish
        return { ok: true, version: this.snapshot.version, entryId: this.id, release: () => this.releaseHold(id) };
      }
    } catch (error) {
      this.releaseHold(id);
      throw error;
    }
    this.releaseHold(id);
    return { ok: false };
  }

  /**
   * Before the editor goes to another form of the same workspace: saves what waits now, and answers
   * whether everything on the screen is saved. Edits held for a publish request are not sent early,
   * which would supersede it (§6.2): it waits for the hold to end. False when a save fails or the state
   * needs the editor's choice; the form's notice says so, and nothing is dropped.
   */
  async settle(): Promise<boolean> {
    // An editor who goes on typing meanwhile starts a save a round; a few are waited for, no more.
    for (let round = 0; round < 10 && this.pending !== null; round += 1) {
      if (this.closed || this.blockedState()) return false;
      if (this.running) {
        await this.running;
      } else if (this.holdTimer !== null) {
        await new Promise<void>((resolve) => this.holdWaiters.push(resolve));
      } else {
        const before = this.savedSeq;
        this.clearTimer();
        await this.flush();
        if (this.savedSeq === before) return false;
      }
    }
    return this.pending === null;
  }

  /** Called when the form unmounts: edits still waiting for the debounce, or held, are sent once, now, and what is not saved is noted until it is. */
  dispose(): void {
    const waiting = this.timer !== null || (this.holdTimer !== null && this.pending !== null);
    this.clearTimer();
    this.clearHoldTimer();
    this.holdId += 1; // a prepare still waiting refuses
    if (waiting) void this.flush(true);
    this.disposed = true;
    this.leftAt = new Date().toISOString();
    this.note();
  }

  private blockedState(): boolean {
    const s = this.snapshot.state;
    return s === 'conflict' || s === 'signed_out' || s === 'restored' || s === 'outdated' || s === 'locked';
  }

  private releaseHold(id: number): void {
    if (id !== this.holdId || this.holdTimer === null) return;
    this.clearHoldTimer();
    // Held edits go now; after a failed save they wait for the next edit or retry, as they would have.
    const s = this.snapshot.state;
    if (this.pending === null || this.closed || this.disposed) return;
    if (s === 'saving') this.rerun = true; // sent after the save in flight, as an edit during it is
    else if (s === 'idle' || s === 'saved') void this.flush();
  }

  private clearHoldTimer(): void {
    if (this.holdTimer !== null) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    for (const resolve of this.holdWaiters.splice(0)) resolve();
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private set(next: Partial<AutosaveSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next };
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** `only`: save this document, made at `seq`, instead of the latest pending one (prepareToPublish). `exit`: in a request that outlives the page. */
  private flush(force = false, only?: { data: unknown; seq: number }, exit = false): Promise<void> {
    this.timer = null;
    if (this.holdTimer !== null && !force) return Promise.resolve(); // held for a publish
    if (this.inFlight) {
      if (this.pending !== null) this.rerun = true;
      return this.running ?? Promise.resolve();
    }
    const run = this.save(force, only, exit);
    this.running = run;
    return run.finally(() => {
      if (this.running === run) this.running = null;
    });
  }

  /** `force`: also after unmount, for the edits `dispose` sends once (directly or after a save in flight). */
  private async save(force = false, only?: { data: unknown; seq: number }, exit = false): Promise<void> {
    if (this.closed || (this.disposed && !force) || this.pending === null) return;
    if (this.snapshot.state === 'conflict' || this.snapshot.state === 'restored' || this.snapshot.state === 'outdated' || this.snapshot.state === 'locked') return;
    // A later pending document stays pending (`clean` is false): it is held, then saved.
    const { data } = only ?? this.pending;
    const sent = only?.seq ?? this.seq;
    const { version } = this.snapshot;
    const digest = digestOf(data);
    const before = this.loose.has(digest);
    this.loose.add(digest);
    this.inFlight = true;
    this.set({ state: 'saving' });
    let next: Partial<AutosaveSnapshot>;
    let persistAfter = false;
    try {
      // One save is a server action that reads the session, the entry and its tenant before the
      // RPC, all with the editor's own session (Task 23 security design). Do not "optimise" it into
      // a save that trusts a tenant or type the browser sends.
      let result = await ((exit ? this.sendExit(version, data) : null) ?? this.send(version, data));
      if (this.id === null && result.entryId !== undefined) this.made(result.entryId);
      if (!result.ok && result.code === 'made' && !this.closed) {
        // Made by an earlier try: what it holds is not known, so all of this is saved, not what changed.
        this.stored = null;
        this.base = null;
        result = await this.send(version, data);
      }
      // Refused, so it is not there; an earlier try of the same may be.
      if (!result.ok && result.code !== 'error' && !before) this.loose.delete(digest);
      if (result.ok) {
        const clean = sent === this.seq;
        if (clean) this.pending = null;
        this.landed(sent, data, result.version);
        next = { version: result.version, state: clean ? 'saved' : 'idle' };
        persistAfter = true;
      } else if (result.code === 'version_conflict') {
        const own = await this.landedUnseen(version);
        if (this.closed) return;
        if (own) {
          // It was this form's own save: go on from it, with what has been typed since.
          const clean = this.pending !== null && sameValue(this.pending.data, own.data);
          if (clean) this.pending = null;
          else this.rerun = true;
          this.landed(clean ? this.seq : own.seq, own.data, own.version);
          next = { version: own.version, state: clean ? 'saved' : 'idle' };
          persistAfter = true;
        } else next = { state: 'conflict' };
      } else if (result.code === 'outdated') {
        next = { state: 'outdated' };
      } else if (result.code === 'draft_locked') {
        next = { state: 'locked' };
      } else if (result.code === 'auth') {
        next = { state: 'signed_out' };
      } else {
        if (this.id === null) this.createFailed = true;
        next = { state: 'error' };
      }
    } catch {
      this.unanswered = { version, data, seq: sent };
      next = { state: (await this.sessionLost()) ? 'signed_out' : 'error' };
    }
    this.inFlight = false;
    // Signed out while the save was in flight: its answer changes nothing and stores nothing.
    if (this.closed) return;
    this.set(next);
    if (persistAfter) this.persist();
    if (next.state === 'conflict' && this.o.loadLatest) void this.loadTheirs();
    if (this.rerun) {
      this.rerun = false;
      if (next.state === 'saved' || next.state === 'idle') {
        this.clearTimer();
        void this.flush(this.disposed); // held edits wait for release; after unmount, sent once
      }
    }
    this.note(); // the form was left meanwhile, and what is known of its last save has changed
  }

  private send(version: number, data: unknown): Promise<SaveDraftResult> {
    const { id } = this;
    if (id === null) return this.o.fresh ? this.o.fresh.create(this.key, data) : Promise.resolve({ ok: false, code: 'error' });
    return this.over ? this.o.save(id, version, data, true) : this.o.save(id, version, data);
  }

  /** The entry is there, whether this answer saved into it or was refused: from here on it is any entry's form. */
  private made(entryId: string): void {
    if (this.closed) return;
    this.o.store?.clear(this.place());
    this.id = entryId;
    this.snapshot = { ...this.snapshot, madeId: entryId };
    this.persist();
    if (!this.disposed) this.o.fresh?.onMade?.(entryId);
  }

  /** A save has landed: the draft holds `data`, and nothing goes over somebody else's version any more. */
  private landed(seq: number, data: unknown, version: number): void {
    this.over = false;
    this.savedSeq = seq;
    this.unanswered = null;
    this.stored = isDocument(data) ? data : null;
    this.base = this.stored === null ? null : version;
    this.loose.clear();
    if (this.pending === null && this.id !== null) this.o.left?.clear(this.id, this.form);
  }

  /** The save in a request that outlives the page; null when there is none, or it can't carry this one. */
  private sendExit(version: number, data: unknown): ReturnType<ExitSave> {
    if (!isDocument(data)) return null;
    const { id } = this;
    if (id === null) return this.o.fresh?.exit?.(this.key, data) ?? null;
    if (!this.o.exit || this.stored === null) return null;
    const change = changeOf(this.stored, data);
    return this.over ? this.o.exit(id, version, change, true) : this.o.exit(id, version, change);
  }

  /**
   * After a refusal at `version`: the newer draft, when it is what an unanswered save of this form at that
   * same version sent. Compared whole, so a colleague's save is never taken for one's own.
   */
  private async landedUnseen(version: number): Promise<{ version: number; data: Record<string, unknown>; seq: number } | null> {
    const lost = this.unanswered;
    if (lost === null || lost.version !== version || !this.o.loadLatest || this.id === null) return null;
    try {
      const now = await this.o.loadLatest(this.id);
      return now.ok && now.version === version + 1 && sameValue(now.data, lost.data) ? { version: now.version, data: now.data, seq: lost.seq } : null;
    } catch {
      return null;
    }
  }

  private async loadTheirs(): Promise<void> {
    const load = this.o.loadLatest;
    const { id } = this;
    if (!load || id === null) return;
    const mine = ++this.loadSeq;
    this.set({ theirs: { status: 'loading' } });
    let theirs: TheirVersion;
    try {
      const result = await load(id);
      theirs = result.ok ? { status: 'ready', version: result.version, data: result.data } : { status: 'failed' };
    } catch {
      theirs = { status: 'failed' };
    }
    // A later load, or a choice already made, wins.
    if (mine === this.loadSeq && this.snapshot.state === 'conflict') this.set({ theirs });
  }

  /** Mirrors the pending data, with the version the next save expects, in the tab's store. */
  private persist(): void {
    const store = this.o.store;
    if (!store || this.closed) return;
    const data = this.pending?.data;
    if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
      store.write(this.place(), { version: this.snapshot.version, data: data as Record<string, unknown>, ...(this.over ? { over: true as const } : {}), ...(this.id === null ? { creationKey: this.key } : {}), ...(this.o.schemaVersion === undefined ? {} : { schemaVersion: this.o.schemaVersion }) });
    } else {
      store.clear(this.place());
    }
  }

  private async sessionLost(): Promise<boolean> {
    try {
      return this.o.sessionIsValid ? !(await this.o.sessionIsValid()) : false;
    } catch {
      return false;
    }
  }
}

/**
 * Autosave for one entry's form. `schedule(data)` takes the complete form data after each edit;
 * `retry()` saves again after `signed_out` or `error` (and, while signed out, the hook tries by
 * itself once the session is back); `saveRestored()` and `discardRestored()` answer a restored
 * copy; `close()` is sign-out; `keepMine()` and `takeTheirs()` resolve a
 * conflict. The version is the draft version the next
 * save will expect. The hook also sends what waits when the tab is hidden, and has the browser ask
 * before the tab is closed while something is unsaved (WR-13).
 */
export type AutosaveActions = {
  schedule: (data: unknown) => void;
  retry: () => void;
  saveRestored: () => void;
  discardRestored: () => void;
  close: () => void;
  keepMine: () => void;
  takeTheirs: () => Record<string, unknown> | null;
  pendingData: () => unknown;
  prepareToPublish: () => Promise<PublishPreparation>;
  settle: () => Promise<boolean>;
  /** The version the last save answered, read when it is asked, where a render's snapshot may be older. */
  savedVersion: () => number;
  /** ⌘S (WR-14): what waits is sent now, or tried again after a failure. */
  saveNow: () => void;
  /** The entry was moved to the trash: what waits is dropped, and leaving asks nothing. */
  abandon: () => void;
};

export function useAutosave(o: AutosaveOptions): AutosaveSnapshot & AutosaveActions {
  const ref = useRef<AutosaveController | null>(null);
  ref.current ??= new AutosaveController(o);
  const controller = ref.current;
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => {
    controller.start();
    return () => controller.dispose();
  }, [controller]);
  // Signed out (M2-17): look again when the editor comes back to this tab, and every few seconds,
  // so the save goes through by itself once they have signed in elsewhere.
  const signedOut = snapshot.state === 'signed_out';
  useEffect(() => {
    if (!signedOut) return;
    const check = () => {
      if (document.visibilityState !== 'hidden') void controller.resume();
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, RESUME_POLL_MS);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    };
  }, [controller, signedOut]);
  // WR-13: closing a laptop, switching tabs or closing the tab hides the page; what waits for the
  // debounce is sent then, not 1.5 s later. `pagehide` too: Safari does not always say a page is hidden
  // as it is left.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') controller.flushNow();
    };
    const onHide = () => controller.leave();
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) controller.returned();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
    };
  }, [controller]);
  // The browser asks before the tab is closed or reloaded, only while something typed is not yet
  // saved; the save is sent as it asks, so it has often landed before the editor answers. The listener
  // is there only meanwhile: a page that always listens is kept out of some browsers' back cache.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!controller.unsettled()) return;
      controller.flushNow();
      event.preventDefault();
      // What older browsers ask by.
      event.returnValue = '';
    };
    let listening = false;
    const sync = () => {
      const wanted = controller.unsettled();
      if (wanted === listening) return;
      listening = wanted;
      if (wanted) window.addEventListener('beforeunload', warn);
      else window.removeEventListener('beforeunload', warn);
    };
    const stop = controller.subscribe(sync);
    sync();
    return () => {
      stop();
      if (listening) window.removeEventListener('beforeunload', warn);
    };
  }, [controller]);
  // Stable for the controller's lifetime, so a caller's useCallback([schedule]) stays stable too.
  const actions = useMemo<AutosaveActions>(
    () => ({
      schedule: (data) => controller.schedule(data),
      retry: () => controller.retry(),
      saveRestored: () => controller.saveRestored(),
      discardRestored: () => controller.discardRestored(),
      close: () => controller.close(),
      keepMine: () => controller.keepMine(),
      takeTheirs: () => controller.takeTheirs(),
      pendingData: () => controller.pendingData(),
      prepareToPublish: () => controller.prepareToPublish(),
      settle: () => controller.settle(),
      savedVersion: () => controller.getSnapshot().version,
      saveNow: () => controller.saveNow(),
      abandon: () => controller.abandon(),
    }),
    [controller],
  );
  return { ...snapshot, ...actions };
}

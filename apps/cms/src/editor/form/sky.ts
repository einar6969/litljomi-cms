import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AutosaveState } from '../autosave';

/**
 * Skýið, the save status drawn as the brand's cloud (docs/design/editor-craft.md section 2): what it
 * shows. `rest` is everything saved, `pending` an edit the debounce has not sent, `saving` a save
 * that has lasted, `saved` the real `saved`, `problem` a save that did not land (error, signed out,
 * conflict), `restored` the tab's copy of unsaved changes waiting for the editor's choice.
 */
export type SkyState = 'rest' | 'pending' | 'saving' | 'saved' | 'problem' | 'restored';

/** Whether the visible label is shown (it is visually hidden otherwise; screen readers always have it). */
export type SkySnapshot = { readonly sky: SkyState; readonly label: boolean };

/** A save shorter than this is never shown as saving: the cloud goes straight from pending to saved. */
export const SAVING_DELAY_MS = 300;
/** Once shown, saving stays at least this long, so it never flickers. */
export const SAVING_MIN_MS = 500;
/** "Vistað" is shown this long, then the label is visually hidden again (the check stays). */
export const SAVED_LABEL_MS = 2500;

const targetOf = (state: AutosaveState, pending: boolean): SkyState => {
  switch (state) {
    case 'saving':
      return 'saving';
    case 'saved':
      return 'saved';
    case 'error':
    case 'signed_out':
    case 'conflict':
      return 'problem';
    case 'restored':
      return 'restored';
    default:
      return pending ? 'pending' : 'rest';
  }
};

/**
 * Maps the real autosave state to what the cloud shows, with two timers: saving is shown only once
 * a save has lasted `SAVING_DELAY_MS` (until then the edit shows as pending), and once shown it lasts
 * at least `SAVING_MIN_MS`. Saved is shown only when the real state is saved, and only after that.
 * The cloud never runs ahead of the real state; a problem shows at once and stays while it lasts.
 * No React here, so the rules can be tested with fake timers.
 */
export class SkyTimeline {
  private snapshot: SkySnapshot = { sky: 'rest', label: false };
  private real: { state: AutosaveState; pending: boolean } = { state: 'idle', pending: false };
  private savingSince: number | null = null;
  private delay: ReturnType<typeof setTimeout> | null = null;
  private hold: ReturnType<typeof setTimeout> | null = null;
  private fade: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): SkySnapshot => this.snapshot;

  /** The real state now: `pending` is whether an edit waits to be saved (`pendingData() !== null`). */
  update(state: AutosaveState, pending: boolean): void {
    this.real = { state, pending };
    this.apply();
  }

  /** Stops the timers (the form unmounts). */
  dispose(): void {
    for (const timer of [this.delay, this.hold, this.fade]) if (timer !== null) clearTimeout(timer);
    this.delay = this.hold = this.fade = null;
  }

  private apply(): void {
    const target = targetOf(this.real.state, this.real.pending);
    if (target === 'problem') {
      this.stopDelay();
      this.stopHold();
      this.savingSince = null;
      this.show('problem', true);
      return;
    }
    if (target === 'saving') {
      this.stopHold();
      if (this.snapshot.sky === 'saving') return;
      this.show('pending', false);
      this.delay ??= setTimeout(() => {
        this.delay = null;
        if (this.real.state !== 'saving') return;
        this.savingSince = Date.now();
        this.show('saving', true);
      }, SAVING_DELAY_MS);
      return;
    }
    this.stopDelay();
    // Saving, once shown, stays its minimum; the real state is read again when it is over.
    if (this.snapshot.sky === 'saving' && this.savingSince !== null) {
      const left = SAVING_MIN_MS - (Date.now() - this.savingSince);
      if (left > 0) {
        this.hold ??= setTimeout(() => {
          this.hold = null;
          this.apply();
        }, left);
        return;
      }
    }
    this.savingSince = null;
    if (target === 'saved') {
      if (this.snapshot.sky === 'saved') return;
      this.show('saved', true);
      this.fade = setTimeout(() => {
        this.fade = null;
        if (this.snapshot.sky === 'saved') this.show('saved', false);
      }, SAVED_LABEL_MS);
      return;
    }
    this.show(target, false);
  }

  private show(sky: SkyState, label: boolean): void {
    if (sky !== 'saved' && this.fade !== null) {
      clearTimeout(this.fade);
      this.fade = null;
    }
    if (this.snapshot.sky === sky && this.snapshot.label === label) return;
    this.snapshot = { sky, label };
    for (const listener of [...this.listeners]) listener();
  }

  private stopDelay(): void {
    if (this.delay !== null) clearTimeout(this.delay);
    this.delay = null;
  }

  private stopHold(): void {
    if (this.hold !== null) clearTimeout(this.hold);
    this.hold = null;
  }
}

/** Skýið's state for the form's autosave state (`SkyTimeline`). */
export function useSky(state: AutosaveState, pending: boolean): SkySnapshot {
  const [timeline] = useState(() => new SkyTimeline());
  const snapshot = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot, timeline.getSnapshot);
  useEffect(() => timeline.update(state, pending), [timeline, state, pending]);
  useEffect(() => () => timeline.dispose(), [timeline]);
  return snapshot;
}

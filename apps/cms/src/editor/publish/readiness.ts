// The readiness line (WR-05): „3 atriði vantar til að birta“, with the way to each. What the form
// shows of the gaps the server found in the draft it last saved or read (`gaps.ts`). No I/O.
//
// **It follows the last save, a beat behind typing.** The gaps are of the saved draft, never of what
// is on the screen: a field filled in is still counted until its save has answered, and one emptied
// is not counted until then. Two things keep it from saying more than a save knows:
//
// - An answer is taken only when it is of a newer draft version than the one held (`accept`), so an
//   answer that comes late never puts an older state over a newer one.
// - Whenever the form's values are replaced by something no save of this form answered (the newer
//   version after a conflict), what is held is forgotten (`forget`), and the line is gone until the
//   next save answers.
//
// **It never says "ready".** The validator is less than publishing checks (`gaps.ts`), so no gaps is
// no promise: the line is then simply not there, and nothing stands in its place.
import { useCallback, useState } from 'react';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';
import { isEmpty } from '../form/version-refs';
import type { Gap } from './gaps';
import { anchor, byReadingOrder, locate, stepsId, type Place, type Step } from './places';
import { problemOf } from './refusal';

/** A gap that stays with its list item: the path's positions are the items' keys. */
type Anchored = { code: string; steps: Step[] };

/** What the last save or read said of the draft. */
export type SavedGaps = {
  /** The draft version it is about; an answer about an older or the same one is not taken. */
  version: number;
  /** Null: not known. */
  gaps: Anchored[] | null;
  /** The saved draft holds something: the editor has started writing. */
  started: boolean;
};

/**
 * What a save of `data` at `version` answered. The positions in the gaps are those of `data`, the
 * very document that was saved, so each is tied to its item there. Gaps that do not fit the data
 * are not known.
 */
export function savedGaps(version: number, gaps: readonly Gap[] | null | undefined, data: Record<string, unknown>): SavedGaps {
  const started = Object.values(data).some((value) => !isEmpty(value));
  if (gaps == null) return { version, gaps: null, started };
  const anchored: Anchored[] = [];
  for (const gap of gaps) {
    const steps = anchor(gap.path, data);
    if (steps === null) return { version, gaps: null, started };
    anchored.push({ code: gap.code, steps });
  }
  return { version, gaps: anchored, started };
}

/** The newer of the two: an answer about the version held, or an older one, changes nothing. */
export const accept = (held: SavedGaps, next: SavedGaps): SavedGaps => (next.version > held.version ? next : held);

/** The form's values were replaced by a version no save here answered: nothing is known of its gaps. */
export const forget = (held: SavedGaps): SavedGaps => ({ ...held, gaps: null });

/** One gap as the line shows it. */
export type ReadinessGap = Place & { id: string };

export type Readiness = {
  gaps: ReadinessGap[];
  /** Every gap is something missing (a field to fill, an item to add); otherwise some are there but must be changed. */
  allMissing: boolean;
};

/**
 * The line's gaps, in the form's order of reading, one for each place an editor has to fill: a group's
 * and a list's gaps are each their own, by path. Null when there is no line to show: nothing is known,
 * the editor has not started writing, the validator has nothing against the draft, or a gap is in no
 * field the form has (a count would then leave it out). An item the editor has removed since the save
 * takes its gaps with it.
 */
export function readinessOf(saved: SavedGaps, fields: readonly FieldDescriptor[], order: readonly string[], data: Record<string, unknown>): Readiness | null {
  if (saved.gaps === null || !saved.started) return null;
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const found = new Map<string, ReadinessGap>();
  let allMissing = true;
  for (const gap of saved.gaps) {
    const place = locate(fields, gap.steps, data);
    if (place === null) return null;
    if (place === 'gone') continue;
    const id = stepsId(gap.steps);
    // One for each place: the first problem found there.
    if (found.has(id)) continue;
    found.set(id, { ...place, id });
    // By the path as the form has it now, as a refusal reads it.
    const path = pathNow(gap.steps, data);
    if (path === null || !problemOf(byKey.get(place.key)!, { code: gap.code, path }).missing) allMissing = false;
  }
  if (found.size === 0) return null;
  const rank = (key: string) => {
    const at = order.indexOf(key);
    return at === -1 ? order.length : at;
  };
  return { gaps: [...found.values()].sort(byReadingOrder(rank)), allMissing };
}

/** The steps as a path of positions in `data`; null when an item is gone. */
function pathNow(steps: readonly Step[], data: Record<string, unknown>): (string | number)[] | null {
  const path: (string | number)[] = [];
  let value: unknown = data;
  for (const step of steps) {
    if (typeof step === 'string') {
      path.push(step);
      value = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[step] : undefined;
      continue;
    }
    const at = Array.isArray(value) ? value.findIndex((item) => (item as { _key?: unknown } | null)?._key === step.item) : -1;
    if (at === -1) return null;
    path.push(at);
    value = (value as unknown[])[at];
  }
  return path;
}

/**
 * „3 atriði vantar til að birta“, or „… þarf að laga til að birta“ when not all of them are something
 * missing. „Atriði“ is the same in the singular and the plural, and both verbs are impersonal, so one
 * sentence serves every number.
 */
export function readinessLine({ gaps, allMissing }: Readiness): string {
  return (allMissing ? t.publish.readiness.missing : t.publish.readiness.toFix).replace('{n}', String(gaps.length));
}

/**
 * The form's hold on what the last save said. `saved` is given every save's answer with the data that
 * was saved; `forget` is called when the form's values are replaced from elsewhere.
 */
export function useSavedGaps(initialVersion: number, initialGaps: readonly Gap[] | null | undefined, initialData: Record<string, unknown>) {
  const [held, setHeld] = useState<SavedGaps>(() => savedGaps(initialVersion, initialGaps, initialData));
  const saved = useCallback((version: number, gaps: readonly Gap[] | null | undefined, data: Record<string, unknown>) => setHeld((was) => accept(was, savedGaps(version, gaps, data))), []);
  const forgotten = useCallback(() => setHeld(forget), []);
  return { held, saved, forget: forgotten };
}

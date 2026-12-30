// Publishing several entries at once (decision 116.5 and 116.6), with no I/O: which entries there are, what became of
// each, and what the heading may say. **Asked for is not published.** An entry counts as on the site only
// when its own proof says so (`displayState`, §7.4); one „Á leiðinni“ is counted as that and nothing more,
// and one that was refused, or never confirmed, is told apart from both.
import { t } from '@/i18n/is';
import { counted } from '../overview';
import { answers, displayState, endedBeforeCommit, type DisplayState, type PublicationStatusRow } from './status';

/**
 * An entry that could be published, at the version that was looked at. `ready`: what waits is only what
 * the editor has just done. `more`: it has other changes that wait; `unpublished`: it is not on the
 * site. Those two are opened and read first.
 */
export type SeveralEntry = {
  id: string;
  version: number;
  title: string | null;
  typeLabel: string | null;
  href: string;
  group: 'ready' | 'more' | 'unpublished';
  /** The type's field labels, to name what a refusal is about. */
  fieldLabels: Readonly<Record<string, string>>;
};

/** The most entries one call asks to publish; the page sends the next ones after it. */
export const MAX_AT_ONCE = 20;

/**
 * What asking for one entry answered: a request, or the reason there is none. `unknown`: no answer came, so
 * there may be one, and neither a publish nor an unchanged site is claimed.
 */
export type Asked = { requestId: string } | { refused: string } | { unknown: string };

/**
 * What became of one entry. `asking`: not answered yet. `pending`: asked for, not proven. `live`: proven on
 * the site. `refused`: nothing changed on the site. `unproven`: it was published, and what came of it can't be said.
 */
export type Outcome = { kind: 'asking' } | { kind: 'pending' } | { kind: 'live' } | { kind: 'refused'; reason: string } | { kind: 'unproven'; reason: string };

/** What became of an entry, from what asking answered and its latest row (undefined: none read yet). */
export function outcomeOf(asked: Asked | undefined, row: PublicationStatusRow | undefined, fieldLabels: Readonly<Record<string, string>>): Outcome {
  if (asked === undefined) return { kind: 'asking' };
  if ('refused' in asked) return { kind: 'refused', reason: asked.refused };
  if ('unknown' in asked) return { kind: 'unproven', reason: asked.unknown };
  if (row === undefined) return { kind: 'pending' };
  const state = displayState(row, { fieldLabels });
  if (state.tone === 'pending') return { kind: 'pending' };
  // The view has an entry's newest request alone. A later one than ours, somebody else's, carries the draft
  // as it was then, ours in it: proven, the entry is on the site. Anything else it ended in says nothing of ours,
  // and neither does another action's proof (what was published before, sent again).
  const ours = answers(row, asked.requestId);
  if (state.tone === 'ok' && (ours || row.action === 'publish')) return { kind: 'live' };
  if (!ours) return { kind: 'unproven', reason: t.publish.several.changed };
  return endedBeforeCommit(row) ? { kind: 'refused', reason: said(state) } : { kind: 'unproven', reason: said(state) };
}

const said = (state: DisplayState): string => (/[.!?…]$/.test(state.label) ? state.label : `${state.label}.`);

export type Counts = Record<Outcome['kind'], number>;

export function countOutcomes(outcomes: readonly Outcome[]): Counts {
  const counts: Counts = { asking: 0, pending: 0, live: 0, refused: 0, unproven: 0 };
  for (const { kind } of outcomes) counts[kind] += 1;
  return counts;
}

/**
 * The heading: „2 á vefnum, 1 á leiðinni, 1 birtist ekki“. Each count is of its own kind, and one that is none is
 * not said. What could not be confirmed is said in a sentence of its own (`unprovenLine`), which is the heading when there is nothing else.
 */
export function severalHeading(counts: Counts): string {
  const s = t.publish.several;
  const all = Object.values(counts).reduce((a, b) => a + b, 0);
  if (counts.asking > 0) return s.asking;
  if (counts.live === all) return counted(all, s.allLive);
  if (counts.pending === all) return counted(all, s.allPending);
  if (counts.unproven === all) return unprovenLine(counts) ?? '';
  return [
    counts.live > 0 ? s.live.replace('{n}', String(counts.live)) : null,
    counts.pending > 0 ? s.pending.replace('{n}', String(counts.pending)) : null,
    counts.refused > 0 ? counted(counts.refused, s.refused) : null,
  ]
    .filter((part) => part !== null)
    .join(', ');
}

/** „Ekki tókst að staðfesta birtingu 2 færslna.“, or null when there is none. */
export const unprovenLine = (counts: Counts): string | null => (counts.unproven > 0 ? counted(counts.unproven, t.publish.several.unproven) : null);

/** The rows in the order they are shown: what did not go first, then what can't be said, then the rest as they were. */
export const rankOf = (outcome: Outcome): number => (outcome.kind === 'refused' ? 0 : outcome.kind === 'unproven' ? 1 : 2);

/** „Birta 3 færslur“. */
export const publishLabel = (n: number): string => counted(n, t.publish.several.publish);

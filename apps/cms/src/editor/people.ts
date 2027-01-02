// People working together (decision 117; spec §2.4), with no I/O: whose name stands on what, which notes and
// types wait on the start page, and how much of it is shown.
//
// **It serves the editors' own use of the editor only (117.3).** Nothing here, and nothing built on it, says of a
// person when they were here, what they opened or how much they did.
import { siteDay, type CalendarDay } from '@/lib/icelandic-date';
import { t } from '@/i18n/is';
import { dayOfDate, distanceOf } from './form/date-distance';
import { initialsOf } from './initials';

/** The tenant's people by name (privileged/editors/people-route), or that they could not be read. */
export type People = { ok: true; you: string; people: { id: string; name: string | null; litljomi: boolean }[]; invitations: number } | { ok: false };
/** The same without what only the start page shows: what an entry's form, in the browser, is given. */
export type Names = Omit<Extract<People, { ok: true }>, 'invitations'> | { ok: false };

export type Tone = 'you' | 'other' | 'operator';
/** Someone as the editor names them: „Þú“, a name, „Litljómi“, or „Annar ritstjóri“ where the name isn't known. */
export type Named = { name: string; tone: Tone; initials: string };

/** Who an account is to the reader. One that no longer edits the site, or whose name can't be read, is „Annar ritstjóri“, never a guess. */
export function namedAs(people: Names, id: string): Named {
  const found = people.ok ? people.people.find((p) => p.id === id) : undefined;
  if (people.ok && id === people.you) return { name: t.home.you, tone: 'you', initials: initialsOf(found?.name ?? null) };
  if (found?.litljomi) return { name: t.home.litljomi, tone: 'operator', initials: initialsOf(t.home.litljomi) };
  return { name: found?.name ?? t.home.otherEditor, tone: 'other', initials: initialsOf(found?.name ?? null) };
}

/** The same for what somebody wrote or changed: null when the names could not be read, for nobody is named then, by any words. */
export const namedIfRead = (people: Names, id: string): Named | null => (people.ok ? namedAs(people, id) : null);

/**
 * Those who have the entry open now, as they are named: never the reader, and never an account marked as
 * Litljómi's (117.1), which the database leaves out by the mark in the session; a session from before the mark
 * is left out here, by the names as the page read them. (An account marked while it has an entry open can be
 * named until its session renews or the page is read again: mark an account before it is given a tenant.) With no names read, nobody is named.
 */
export function presentPeople(people: Names, ids: readonly string[]): Named[] {
  if (!people.ok) return [];
  const hidden = new Set(people.people.filter((p) => p.litljomi).map((p) => p.id));
  return [...new Set(ids)].filter((id) => id !== people.you && !hidden.has(id)).map((id) => namedAs(people, id));
}

/** A note as `api.entry_note_list` gives it. Days are `YYYY-MM-DD`; `place` is its order within its entry. */
export type Note = { id: string; entry_id: string; field: string | null; text: string; remind_on: string | null; author_id: string; written_on: string; place: number };

export const NOTE_MAX = 1000;

/** Newest first. */
export const newestFirst = (notes: readonly Note[]): Note[] => [...notes].sort((a, b) => b.place - a.place);

/** Today on the site's calendar, as the database writes a day. */
export function todayOf(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** A dated note asks for a look from its day on, until it is removed or its date is moved (117.12). */
export const isDue = (note: Pick<Note, 'remind_on'>, today: string): boolean => note.remind_on !== null && note.remind_on <= today;

/** „í dag“, „fyrir um 3 mánuðum“, „eftir 6 daga“: how far a `YYYY-MM-DD` day is from today; '' for one that is no day. */
export function dayDistance(day: string, now: Date): string {
  const target = dayOfDate(day);
  const today = siteDay(now);
  return target && today ? distanceOf(target, today) : '';
}

/** The day so many whole months before `day`; the last of the month where it has no such day. */
function monthsBefore({ year, month, day }: CalendarDay, months: number): string {
  const index = year * 12 + (month - 1) - months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** When a type's content was last known to be right: the later of its last change and the last „Allt er rétt“. */
export type Reviewed = { on: string; by: 'change' | 'confirmation' };

export function lastReviewed(changedAt: string | null, confirmedOn: string | null): Reviewed | null {
  const changedOn = changedAt?.slice(0, 10) ?? null;
  if (confirmedOn !== null && (changedOn === null || confirmedOn >= changedOn)) return { on: confirmedOn, by: 'confirmation' };
  return changedOn === null ? null : { on: changedOn, by: 'change' };
}

/** Whether content last known right that day has stood for `months` whole months. */
export function isStale(reviewed: Reviewed, months: number, now: Date): boolean {
  const today = siteDay(now);
  return today !== null && reviewed.on <= monthsBefore(today, months);
}

/** The most „Bíður þín“ opens with of each kind (117.10); all of it is behind the card's one „Sýna allar“. */
export const SHOWN = { notes: 3, stale: 3, changes: 3, agenda: 3 } as const;
/** The most it ever lists of a kind. */
export const LISTED = 50;
/** Due notes are read and listed further, since they are to stay until resolved (117.12). Past this the longest due stand, and a line says that more are waiting. */
export const DUE_LISTED = 200;

/** The lines to show of a kind, and how many are left out. */
export function shownOf<T>(all: readonly T[], limit: number, showAll: boolean, listed: number = LISTED): { shown: T[]; hidden: number } {
  const shown = all.slice(0, showAll ? listed : limit);
  return { shown, hidden: all.length - shown.length };
}

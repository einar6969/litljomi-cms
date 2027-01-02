import 'server-only';
import type { StructureNode } from '@litljomi/cms-schema';
import { t } from '@/i18n/is';
import { formatDate, formatDayMonth, formatTime, reykjavikParts } from '@/lib/icelandic-date';
import type { ActivityGroup, PublicationState } from '../activity';
import type { ActivityItem, ActivityLine, Who } from '../activity-line';
import type { ActivityRow, ActivityRowKind } from '../history';
import type { People } from '../home/People';
import { initialsOf } from '../initials';
import { isSingular } from '../overview';
import { editingHref, singleName, structureLabel } from '../structure';
import type { ActivityFacts } from './activity';

// „Virkni“ in words (decision 111.5, 111.6; the copy: Einar, 2026-12-28), on the server, so that the
// browser never learns whose an act is that names nobody.

const h = t.home;

type Words = { people: People; tenantSlug: string; structure: StructureNode[]; typeLabel: (type: string) => string | undefined; now: Date };

/** Litljómi is named for what it does to the site, and for nothing else (decision 111.6). */
const NAMES_LITLJOMI: ReadonlySet<ActivityRowKind> = new Set(['published', 'withdrawn']);

/**
 * The person an event names. „Þú“ for the reader, the name of an editor of the tenant (in the
 * nominative, as the history names them, decision 95), „Annar ritstjóri“ for anyone else or a member
 * without a name. An account marked as Litljómi's is „Litljómi“ for a publication and a withdrawal, and
 * named for nothing else. Null: nobody is named, and the line is worded without them.
 */
function whoIs(actor: string | null, kind: ActivityRowKind, people: People): (Who & { label: string; you: boolean }) | null {
  if (actor === null && !NAMES_LITLJOMI.has(kind)) return null;
  const person = people.ok ? people.people.find((p) => p.id === actor) : undefined;
  if (people.ok && actor === people.you) return { label: h.you, initials: initialsOf(person?.name ?? null), tone: 'you', you: true };
  if (person?.litljomi) return NAMES_LITLJOMI.has(kind) ? { label: h.litljomi, initials: '', tone: 'litljomi', you: false } : null;
  if (person?.name) return { label: person.name, initials: initialsOf(person.name), tone: 'other', you: false };
  return { label: h.otherEditor, initials: '', tone: 'unknown', you: false };
}

/** „Í dag“, „Í gær“, or the date: a day's heading. */
function dayLabel(key: string, now: Date): string {
  const [y, m, d] = key.split('-').map(Number);
  const today = reykjavikParts(now);
  if (!today || y === undefined || m === undefined || d === undefined) return key;
  const diff = (Date.UTC(today.year, today.month - 1, today.day) - Date.UTC(y, m - 1, d)) / 86_400_000;
  if (diff === 0) return capital(t.overview.today);
  if (diff === 1) return capital(t.overview.yesterday);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  return y === today.year ? formatDayMonth(date) : formatDate(date);
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const fill = (text: string, name: string, value: string | number): string => text.replace(`{${name}}`, () => String(value));
const counted = (n: number, one: string, many: string): string => fill(isSingular(n) ? one : many, 'n', n);
const moment = (row: ActivityRow) => ({ at: row.at, time: formatTime(row.at) });

/** Two names, then „og {n} til“. */
const titlesOf = (titles: readonly string[]): string => {
  const two = titles.slice(0, 2).join(', ');
  return titles.length > 2 ? fill(fill(h.groupMore, 'n', titles.length - 2), 'titles', two) : two;
};

/** The names of the details that changed in any of these events, in one order; the focal point's two axes are one. */
function detailsChanged(rows: readonly ActivityRow[]): string {
  const changed = new Set(rows.flatMap((row) => row.fields ?? []).map((field) => (field === 'focal_x' || field === 'focal_y' ? 'focal' : field)));
  const names = (Object.keys(h.detailFields) as (keyof typeof h.detailFields)[]).filter((field) => changed.has(field)).map((field) => h.detailFields[field]);
  return capital(names.join(', '));
}

/** What an entry's row says of its state: a save is not published, a publication as far as it is known. */
const stateWords = (kind: ActivityRowKind, state: PublicationState): string =>
  kind === 'saved' ? h.unpublished : kind === 'published' && state === 'onTheWay' ? h.onTheWay : kind === 'published' && state === 'notConfirmed' ? h.notConfirmed : '';

/** What a line is about, each with its events, by the newest: entries, files, or for a move the lists moved in. */
function subjectsOf({ kind, rows }: ActivityGroup): ActivityRow[][] {
  const found = new Map<string, ActivityRow[]>();
  for (const row of rows) {
    const id = (kind === 'moved' ? row.entry_type : kind === 'details' ? row.asset_id : row.entry_id) ?? row.key;
    const events = found.get(id);
    if (events) events.push(row);
    else found.set(id, [row]);
  }
  return [...found.values()];
}

function lineOf(group: ActivityGroup, facts: ActivityFacts, words: Words): ActivityLine {
  const { kind, rows } = group;
  const { people, tenantSlug, structure, typeLabel, now } = words;
  const newest = rows[0]!;
  const who = whoIs(group.actor, kind, people);

  const subjects = subjectsOf(group).map((events) => {
    const row = events[0]!;
    const type = row.entry_type;
    // A single page's name is its type's label, which is not said twice.
    const single = type === null ? undefined : singleName(structure, type);
    const label = type === null || single !== undefined ? undefined : typeLabel(type);
    const image = row.mime?.startsWith('image/') === true;
    const inLibrary = row.asset_id !== null && facts.files.has(row.asset_id);
    const base = `/t/${encodeURIComponent(tenantSlug)}`;
    const about =
      kind === 'details'
        ? { title: row.filename ?? '', href: inLibrary ? `${base}/assets/${row.asset_id}` : null, picture: inLibrary && image ? row.asset_id : undefined }
        : kind === 'moved'
          ? { title: label ?? h.orderOf, href: type === null ? null : editingHref(structure, tenantSlug, type, null), picture: undefined }
          : {
              title: single ?? (row.title || (type === null ? undefined : structureLabel(structure, type)) || t.entries.untitled),
              href: type === null || row.entry_id === null ? null : editingHref(structure, tenantSlug, type, { ...row, id: row.entry_id }),
              picture: row.archived_at === null && row.entry_id !== null ? facts.thumbs.get(row.entry_id) : undefined,
            };
    return { row, events, label, image, ...about, state: facts.states.get(row.key) ?? null };
  });
  type Subject = (typeof subjects)[number];
  const one = subjects.length === 1 ? subjects[0]! : null;

  // The state that holds for everything the line is about stands on it; one that differs, inside it.
  const stateOf = (s: Subject) => stateWords(kind, s.state);
  const state = subjects.every((s) => stateOf(s) === stateOf(subjects[0]!)) ? stateOf(subjects[0]!) : '';
  const changed = (s: Subject) => (kind === 'details' ? detailsChanged(s.events) : '');
  const times = (s: Subject) => (kind !== 'moved' && s.events.length > 1 ? counted(s.events.length, h.timesOne, h.timesMany) : '');
  const titles = titlesOf(subjects.map((s) => s.title));

  const said = ((): Pick<ActivityLine, 'lead' | 'what' | 'tail'> & { meta: string[] } => {
    const verb = who ? `${who.label} ${who.you ? h.verbs[kind].you : h.verbs[kind].other}` : '';
    if (kind === 'details') {
      const n = subjects.length;
      const images = subjects.every((s) => s.image);
      const file = one?.title;
      const meta = [h.inLibrary, one ? changed(one) : ''];
      if (who) return { lead: verb, what: file ? fill(h.detailsOf, 'file', file) : images ? counted(n, h.detailsOfImagesOne, h.detailsOfImagesMany) : counted(n, h.detailsOfFilesOne, h.detailsOfFilesMany), tail: '', meta };
      const nobody = h.nobody;
      return { lead: '', what: file ? fill(nobody.details.what, 'file', file) : images ? counted(n, nobody.detailsImagesOne, nobody.detailsImagesMany) : counted(n, nobody.detailsFilesOne, nobody.detailsFilesMany), tail: nobody.details.done, meta };
    }
    if (kind === 'moved') {
      const meta = [subjects.flatMap((s) => s.label ?? []).join(', ')];
      return who ? { lead: verb, what: h.orderOf, tail: '', meta } : { lead: '', what: h.nobody.moved.what, tail: h.nobody.moved.done, meta };
    }
    if (who) return { lead: verb, what: one ? one.title : counted(subjects.length, h.groupOne, h.groupMany), tail: '', meta: [one ? (one.label ?? '') : titles, state] };
    // Without a person the entries are named and not counted: the approved words take them as they are.
    const lead = kind === 'trashed' ? h.nobody.trashed : kind === 'untrashed' ? h.nobody.untrashed : h.savedByNobody;
    return { lead, what: titles, tail: '', meta: [one?.label ?? '', state] };
  })();

  const first = moment(rows.at(-1)!);
  const last = moment(newest);
  const item = (s: Subject): ActivityItem => ({
    key: s.row.key,
    title: s.title || t.entries.untitled,
    detail: [times(s), changed(s), stateOf(s) === state ? '' : stateOf(s)].filter(Boolean).join(' · '),
    ...moment(s.row),
    href: s.href,
    ...(s.picture === undefined ? {} : { picture: s.picture }),
  });
  return {
    key: newest.key,
    day: group.day,
    dayLabel: dayLabel(group.day, now),
    kind,
    proven: kind === 'published' && subjects.every((s) => s.state === 'proven'),
    who: who ? { initials: who.initials, tone: who.tone } : { initials: '', tone: 'unknown' },
    lead: said.lead,
    what: said.what,
    tail: said.tail,
    meta: said.meta.filter(Boolean),
    times: one && times(one) ? `${times(one)}, ` : '',
    from: first.time === last.time ? null : first,
    to: last,
    href: one ? one.href : null,
    // A line about one thing shows its box also when it is empty; a stack is only of pictures.
    pictures: one ? (one.picture === undefined ? [] : [one.picture]) : subjects.flatMap((s) => s.picture ?? []).slice(0, 3),
    items: one ? [] : subjects.map(item),
  };
}

/** The page's lines in words, for the reader `people` knows as „Þú“. */
export const activityLines = (facts: ActivityFacts, words: Words): ActivityLine[] => facts.groups.map((group) => lineOf(group, facts, words));

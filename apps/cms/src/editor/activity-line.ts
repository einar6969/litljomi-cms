// A line of „Virkni“ as the browser gets it: worded, on the server (editor/server/activity-lines.ts).
// It names whom the words name and holds no account: an act nobody is named for says nothing of whose it was.
import type { ActivityCursor, ActivityRowKind } from './history';

export type Who = { initials: string; tone: 'you' | 'other' | 'litljomi' | 'unknown' };

/** One of the things a line is about, as it opens to them. */
export type ActivityItem = {
  key: string;
  title: string;
  /** „2 sinnum“, the details that changed, „ekki staðfest á vef“; '' for none. */
  detail: string;
  at: string;
  time: string;
  href: string | null;
  /** A file's id; null for an empty box, undefined for no box. */
  picture?: string | null;
};

export type ActivityLine = {
  /** Its newest event's. */
  key: string;
  day: string;
  /** „Í dag“, „Í gær“, or the date. */
  dayLabel: string;
  kind: ActivityRowKind;
  /** A publication, or several, every one proven on the site: only then is its mark green. */
  proven: boolean;
  who: Who;
  /** „Þú birtir“; '' when the line begins with its subject. */
  lead: string;
  what: string;
  /** „breytt“, after a subject nobody is named for; '' for none. */
  tail: string;
  /** Under it, before the time. */
  meta: string[];
  /** „3 sinnum, “ before the time; '' for once. */
  times: string;
  /** The first event's time, when it is another minute than the newest's. */
  from: { at: string; time: string } | null;
  to: { at: string; time: string };
  /** Where the line leads when it is about one thing; null when there is no page to open. */
  href: string | null;
  pictures: (string | null)[];
  /** What it opens to when it is about several things, newest first; else none. */
  items: ActivityItem[];
};

/** One page as the route for older activity answers it. */
export type ActivityAnswer = { lines: ActivityLine[]; next: ActivityCursor | null };

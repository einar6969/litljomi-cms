// „The quiet day“ (SI-02): when nothing waits, what was looked at and when. It names a check only where the tenant has
// what is checked, and the page shows it only when every read succeeded (HomeView): „not read“ is never „nothing“.
import { t } from '@/i18n/is';
import { formatDayMonth, formatTime } from '@/lib/icelandic-date';

export type QuietChecks = {
  /** There is a site, so a publication can fail. */
  publishing: boolean;
  /** The module has pictures. */
  alts: boolean;
  /** The module names content that goes stale. */
  review: boolean;
  /** The tenant asks for photos, so some may have been sent. */
  photos: boolean;
  /** Since when the link check has asked every address of this tenant; null where it is off or has any still to ask. */
  linksCheckedAt: string | null;
};

/** „Skoðað kl. 12:00: óbirt uppköst, … og tenglar (síðast athugaðir 28. des.).“ */
export function checkedLine(now: Date, { publishing, alts, review, photos, linksCheckedAt }: QuietChecks): string {
  const q = t.home.quiet;
  const what = [
    q.drafts,
    publishing ? q.failed : null,
    q.notes,
    alts ? q.alts : null,
    review ? q.review : null,
    photos ? q.photos : null,
    linksCheckedAt === null ? null : q.links.replace('{day}', formatDayMonth(linksCheckedAt)),
  ].filter((item): item is NonNullable<typeof item> => item !== null);
  const list = `${what.slice(0, -1).join(', ')}${q.and}${what.at(-1)}`;
  return q.checked.replace('{time}', formatTime(now)).replace('{what}', list);
}

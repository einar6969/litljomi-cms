import type { StructureNode } from "@litljomi/cms-schema";
import Link from "next/link";
import type { ActivityDay, ActivityEvent } from "@/editor/activity";
import { editingHref, structureLabel } from "@/editor/structure";
import { EntryThumb } from "@/editor/EntryThumb";
import { isSingular } from "@/editor/overview";
import { t } from "@/i18n/is";
import {
  formatDate,
  formatDayMonth,
  formatTime,
  reykjavikParts,
} from "@/lib/icelandic-date";
import { LinkPending } from "@/ui/LinkPending";

/** The tenant's people as the start page names them (privileged/editors/people-route, without addresses). */
export type People =
  | {
      ok: true;
      you: string;
      people: { id: string; name: string | null; litljomi: boolean }[];
      invitations: number;
    }
  | { ok: false };

type Who = {
  label: string;
  initials: string;
  tone: "you" | "other" | "litljomi" | "unknown";
  you: boolean;
};

/**
 * The person an event names. „Þú“ for the reader, the name of an editor of the tenant (in the
 * nominative, as the history panel names them, decision 95), „Annar ritstjóri“ for anyone else or a
 * member without a name. An account marked as Litljómi's is „Litljómi“ for a publication, as in the
 * history panel (decision 95), and named for nothing else (decision 94.5): its save or trashing
 * names nobody. Null: nobody can be named.
 */
function whoIs(
  actor: string | null,
  people: People,
  publication: boolean,
): Who | null {
  if (actor === null) return null;
  if (people.ok && actor === people.you)
    return {
      label: t.home.you,
      initials: initialsOf(
        people.people.find((p) => p.id === actor)?.name ?? null,
      ),
      tone: "you",
      you: true,
    };
  const person = people.ok
    ? people.people.find((p) => p.id === actor)
    : undefined;
  if (person?.litljomi)
    return publication
      ? { label: t.home.litljomi, initials: "L", tone: "litljomi", you: false }
      : null;
  if (person?.name)
    return {
      label: person.name,
      initials: initialsOf(person.name),
      tone: "other",
      you: false,
    };
  return {
    label: t.home.otherEditor,
    initials: "",
    tone: "unknown",
    you: false,
  };
}

function initialsOf(name: string | null): string {
  if (!name) return "";
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")
  ).toUpperCase();
}

/** „Í dag“, „Í gær“, or the date: a day heading of the timeline. */
function dayLabel(key: string, now: Date): string {
  const [y, m, d] = key.split("-").map(Number);
  const today = reykjavikParts(now);
  if (!today || y === undefined || m === undefined || d === undefined)
    return key;
  const diff =
    (Date.UTC(today.year, today.month - 1, today.day) - Date.UTC(y, m - 1, d)) /
    86_400_000;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (diff === 0) return cap(t.overview.today);
  if (diff === 1) return cap(t.overview.yesterday);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  return y === today.year ? formatDayMonth(date) : formatDate(date);
}

function Avatar({ who }: { who: Who | null }) {
  const tone = who?.tone ?? "unknown";
  return (
    <span className={`home-av home-av-${tone}`} aria-hidden="true">
      {who?.tone === "litljomi" ? (
        <svg
          width="14"
          height="10"
          viewBox="0 0 20 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M5.5 13h9.5a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 4.8 6.2 3.4 3.4 0 0 0 5.5 13Z" />
        </svg>
      ) : (
        who?.initials || ""
      )}
    </span>
  );
}

function EventRow({
  event,
  people,
  tenantSlug,
  structure,
  typeLabel,
  thumbs,
}: {
  event: ActivityEvent;
  people: People;
  tenantSlug: string;
  structure: StructureNode[];
  typeLabel: (type: string) => string | undefined;
  thumbs: ReadonlyMap<string, string | null>;
}) {
  const who = whoIs(event.actor, people, event.kind === "published");
  const verbs = t.home.verbs[event.kind];
  const title =
    event.entry.title ||
    structureLabel(structure, event.entry.type) ||
    t.entries.untitled;
  const href = editingHref(
    structure,
    tenantSlug,
    event.entry.type,
    event.entry,
  );
  const thumb = thumbs.get(event.entry.id);
  return (
    <li>
      {/* The whole row is the link: one target, 44 px or more on a phone. */}
      <Link href={href} prefetch={false} className="home-ev">
        <span className={`home-ev-av home-kind-${event.kind}`}>
          <Avatar who={who} />
        </span>
        <span className="home-ev-t">
          <span className="home-ev-who">
            {who
              ? `${who.label} ${who.you ? verbs.you : verbs.other}`
              : t.home.savedByNobody}
          </span>{" "}
          <span className="home-ev-title">
            {title}
            <LinkPending />
          </span>
        </span>
        <span className="home-ev-meta">
          {typeLabel(event.entry.type)
            ? `${typeLabel(event.entry.type)} · `
            : ""}
          <time dateTime={event.at} className="num">
            {formatTime(new Date(event.at))}
          </time>
        </span>
        {thumb !== undefined ? (
          <EntryThumb tenantSlug={tenantSlug} assetId={thumb} />
        ) : (
          <span className="home-ev-nothumb" />
        )}
      </Link>
    </li>
  );
}

/**
 * „Virkni“: the timeline (editor/activity.ts) with its people named. It waits for the names alone;
 * the rows' facts were read with the rest of the page. Names that could not be read leave every row
 * to „Þú“ or „Annar ritstjóri“, never a guess.
 */
export async function Activity({
  days,
  peoplePromise,
  tenantSlug,
  structure,
  typeLabel,
  thumbs,
  now,
}: {
  days: ActivityDay[];
  peoplePromise: Promise<People>;
  tenantSlug: string;
  structure: StructureNode[];
  typeLabel: (type: string) => string | undefined;
  thumbs: ReadonlyMap<string, string | null>;
  now: Date;
}) {
  const people = await peoplePromise;
  return (
    <section
      className="home-card home-activity"
      aria-labelledby="home-activity-h"
    >
      <div className="home-card-h">
        <h2 id="home-activity-h">{t.home.activity}</h2>
        <span className="home-legend" aria-hidden="true">
          <span className="home-legend-i home-kind-published">
            {t.home.legend.published}
          </span>
          <span className="home-legend-i home-kind-saved">
            {t.home.legend.saved}
          </span>
          <span className="home-legend-i home-kind-trashed">
            {t.home.legend.trashed}
          </span>
        </span>
      </div>
      {days.length === 0 ? (
        <p className="home-empty">{t.home.noActivity}</p>
      ) : (
        days.map((day) => (
          <div key={day.key} className="home-day">
            <h3 className="home-day-h">{dayLabel(day.key, now)}</h3>
            <ul className="home-evs">
              {day.events.map((event) => (
                <EventRow
                  key={`${event.kind}-${event.entry.id}-${event.at}`}
                  event={event}
                  people={people}
                  tenantSlug={tenantSlug}
                  structure={structure}
                  typeLabel={typeLabel}
                  thumbs={thumbs}
                />
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

/**
 * „Ritstjórar“: only where more than one person edits the site, or an invitation waits. Names, the
 * reader marked „(þú)“, and how many invitations wait; inviting is on the account page (decision 94).
 * Accounts marked as Litljómi's are not listed, as on the account page.
 */
export async function Editors({
  peoplePromise,
  tenantSlug,
}: {
  peoplePromise: Promise<People>;
  tenantSlug: string;
}) {
  const people = await peoplePromise;
  if (!people.ok) return null;
  const editors = people.people.filter((p) => !p.litljomi);
  if (editors.length < 2 && people.invitations === 0) return null;
  const sorted = [...editors].sort(
    (a, b) => Number(b.id === people.you) - Number(a.id === people.you),
  );
  const invites = (
    isSingular(people.invitations) ? t.home.invitesOne : t.home.invitesMany
  ).replace("{n}", String(people.invitations));
  return (
    <section
      className="home-card home-editors"
      aria-labelledby="home-editors-h"
    >
      <div className="home-card-h">
        <h2 id="home-editors-h">{t.home.editors}</h2>
        <Link
          href={`/t/${encodeURIComponent(tenantSlug)}/account`}
          className="home-more"
          prefetch={false}
        >
          {t.home.account} →
        </Link>
      </div>
      <ul className="home-people">
        {sorted.map((p) => (
          <li key={p.id} className="home-person">
            <Avatar
              who={{
                label: p.name ?? "",
                initials: initialsOf(p.name),
                tone: p.id === people.you ? "you" : "other",
                you: p.id === people.you,
              }}
            />
            <span>
              {p.name ?? t.home.otherEditor}
              {p.id === people.you ? (
                <span className="home-muted"> {t.home.youSuffix}</span>
              ) : null}
            </span>
          </li>
        ))}
        {people.invitations > 0 ? (
          <li className="home-person home-person-invite">
            <span className="home-av home-av-invite" aria-hidden="true">
              +{people.invitations}
            </span>
            <span className="home-muted">{invites}</span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

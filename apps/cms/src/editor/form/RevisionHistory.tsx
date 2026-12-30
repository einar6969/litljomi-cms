'use client';

import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { formatDayHeading, formatTime } from '@/lib/icelandic-date';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { HelpLink } from '@/ui/HelpLink';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import type { HistoryCursor, HistoryItem, HistoryPage } from '../history';
import { isSingular } from '../overview';
import { siteTime, versionTime } from '../publish/controls';
import type { PublicationStatusRow } from '../publish/status';
import { loadSetAhead } from '../publish/use-schedule';
import type { ReplacedDraft } from '../replaced';
import type { FieldDescriptor } from './descriptors';
import { foldHistory, lastConfirmed, newestState, onSiteLines, repeatsLine, repeatTime, whatHappened, type HeldHistory, type HistoryRow, type NewestState } from './history-rows';
import { loadPublishers } from './publisher-loader';
import { ReplacedComparison, type ReplacedComparisonProps } from './ReplacedComparison';
import { VersionComparison, type VersionComparisonProps } from './VersionComparison';

/**
 * What the history says of the accounts in it, by id: a name, or the words for one without; and who last
 * saved the draft, at the version that was asked about.
 */
export type HistoryPeople = { names: ReadonlyMap<string, string>; savedBy: { version: number; name: string | null } | null };

export const NOBODY_YET: HistoryPeople = { names: new Map(), savedBy: null };

/** What the frame that opens the panel gives it (EditorBar, IntroFrame). */
export type HistoryFrame = {
  /** The entry's name, under the heading. */
  sub: string;
  onClosed: () => void;
  returnFocus?: RefObject<HTMLElement | null>;
};

type Props = HistoryFrame &
  Pick<VersionComparisonProps, 'tenantSlug' | 'entryId' | 'fields' | 'settle' | 'unsaved' | 'blocked' | 'publishing' | 'onRestored' | 'onFetchField'> & {
    /** The reader, as Supabase Auth verified them for the page. */
    userId: string;
    /** What has been read of the history. The form keeps it, so the panel opens with it the next time. */
    history: HeldHistory;
    /** The newest request's row, if known, and the last committed one (`usePublication`): what the site is known to show. */
    request: PublicationStatusRow | null;
    siteRow: PublicationStatusRow | null;
    /** The draft version the form is at: past the one the history was read with, the reader saved it. */
    version: number;
    /** The names read so far, kept by the form as the history is. */
    people: HistoryPeople;
    onPeople: (update: (known: HistoryPeople) => HistoryPeople) => void;
    /** Reads the page that starts at `before`; rejects when it could not be read. */
    loadOlder: (before: HistoryCursor) => Promise<HistoryPage>;
    onOlder: (before: HistoryCursor, page: HistoryPage) => void;
    readPublishers?: typeof loadPublishers;
    readSetAhead?: typeof loadSetAhead;
    /** The drafts that something else replaced and that are still kept, the latest first (§5.5). */
    replaced?: readonly ReplacedDraft[];
    /** Reads them again, as the panel opens: a colleague may have replaced one since the page was read. */
    onReadReplaced?: () => void;
    onTaken?: ReplacedComparisonProps['onTaken'];
  };

const h = t.editor.history;
const NONE: readonly ReplacedDraft[] = [];

/** The entry's requests that were set beforehand, read once there is a withdrawal to say it of. A read that fails says nothing. */
function useSetAhead(entryId: string, asked: string, load: typeof loadSetAhead): ReadonlySet<string> {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (asked === '') return;
    let live = true;
    load(entryId).then(
      (found) => live && setIds(found),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [entryId, asked, load]);
  return ids;
}

/**
 * „Fyrri útgáfur“ (decision 111; spec §5.5): the entry's versions and withdrawals, newest first, by what
 * changed in each and who published it (`history-rows.ts` says what each row says), in the panel that
 * EditorBar and IntroFrame open. A version opens in the same panel, as a comparison
 * (`VersionComparison`), which is where a restore starts; the way back leads to its row.
 *
 * Above them stand the drafts that something else replaced (§5.5), also for an entry never published. Each
 * opens in the same way, beside the draft as it is now, which is where it is taken back.
 *
 * It is mounted as the panel opens, and only then asks who the others are, a page at a time; when the
 * form has the names, or there is nobody to name, it asks nothing. Until then the line keeps its height,
 * empty; a read that fails says „Annar ritstjóri“, and the next opening asks again.
 */
export function RevisionHistory({
  sub, onClosed, returnFocus, tenantSlug, entryId, fields, settle, unsaved, blocked, publishing, onRestored, onFetchField,
  userId, history, request, siteRow, version, people, onPeople, loadOlder, onOlder, readPublishers = loadPublishers, readSetAhead = loadSetAhead, replaced = NONE, onReadReplaced, onTaken,
}: Props) {
  const now = new Date();
  const items = history.pages.flatMap((page) => page.items);
  const rows = foldHistory(items);
  const state = newestState(rows, request, siteRow);
  const confirmedBefore = lastConfirmed(rows, state);
  const onSite = onSiteLines(rows, state, now);

  const { draft } = history;
  const [unread, setUnread] = useState(false);
  // Each page is asked about once while the panel is open.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const { before, items } of history.pages) {
      const others = [...new Set(items.map((i) => i.actor))].filter((id) => id !== userId && !people.names.has(id));
      const saved = before === null && draft !== null && draft.saved_by !== null && draft.saved_by !== userId && people.savedBy?.version !== draft.version ? draft.version : null;
      const key = `${before?.id ?? ''}:${items[0]?.id ?? ''}:${saved ?? ''}`;
      if ((others.length === 0 && saved === null) || asked.current.has(key)) continue;
      asked.current.add(key);
      void readPublishers(tenantSlug, entryId, before).then((answer) => {
        if (answer === null) return setUnread(true);
        const said = new Map(answer.publishers.map((p) => [p.id, p.litljomi ? h.byLitljomi : (p.name ?? h.byOther)]));
        onPeople((known) => ({
          names: new Map([...known.names, ...others.map((id) => [id, said.get(id) ?? h.byOther] as const)]),
          savedBy: saved === null ? known.savedBy : { version: answer.draftVersion ?? saved, name: answer.savedBy },
        }));
      });
    }
  }, [history.pages, draft, userId, people, readPublishers, tenantSlug, entryId, onPeople]);
  /** „Þú birtir“, „{nafn} birti“; a withdrawal has the name alone. */
  const who = (item: HistoryItem): string => {
    if (item.actor === userId) return item.action === 'publish' ? h.publishedByMe : h.byMe;
    const name = people.names.get(item.actor) ?? (unread ? h.byOther : null);
    if (name === null) return '\u00a0';
    return item.action === 'publish' ? h.publishedBy.replace('{name}', () => name) : name;
  };
  // A withdrawal the clock asked for, in the name of whoever had set the time: they may not have been here then.
  const setAhead = useSetAhead(entryId, items.flatMap((item) => (item.action === 'unpublish' ? [item.id] : [])).join(), readSetAhead);
  const whoAndHow = (item: HistoryItem): string => (setAhead.has(item.id) ? `${who(item)}, ${t.publish.schedule.ahead}` : who(item));

  const list = useRef<HTMLElement>(null);
  /** A row's own control; a withdrawal's row, which has none, takes the focus itself. */
  const focusRow = (id: string) => [...(list.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])].find((el) => el.dataset.row === id)?.focus();

  // The version opened, in the list's place: the list stays, hidden, with what was opened in it.
  const [openedId, setOpenedId] = useState<string | null>(null);
  const opened = rows.find((row) => row.item.id === openedId && isVersion(row.item)) ?? null;
  // A replaced draft opened: held itself, so that one that expires meanwhile stays to say so.
  const [openedDraft, setOpenedDraft] = useState<ReplacedDraft | null>(null);
  const kept = replaced.filter((r) => new Date(r.expires_at) > now);
  const readReplaced = useEffectEvent(() => onReadReplaced?.());
  useEffect(() => readReplaced(), []);
  const cameFrom = useRef<string | null>(null);
  const isOpen = opened !== null || openedDraft !== null;
  useLayoutEffect(() => {
    if (isOpen) list.current?.closest('.dlg-body')?.scrollTo?.({ top: 0 });
    else if (cameFrom.current !== null) {
      focusRow(cameFrom.current);
      cameFrom.current = null;
    }
  }, [isOpen]);
  const open = (id: string) => {
    cameFrom.current = id;
    setOpenedId(id);
  };
  const openDraft = (draft: ReplacedDraft) => {
    cameFrom.current = draft.id;
    setOpenedDraft(draft);
  };
  const back = () => {
    setOpenedId(null);
    setOpenedDraft(null);
  };

  // „Sýna eldri“: the focus goes to the first row that came, and how many came is said.
  const [older, setOlder] = useState<'idle' | 'reading' | 'failed'>('idle');
  const [added, setAdded] = useState('');
  const came = useRef<{ first: string; rows: number } | null>(null);
  const readOlder = async () => {
    const before = history.next;
    if (before === null || older === 'reading') return;
    setOlder('reading');
    setAdded('');
    try {
      const page = await loadOlder(before);
      came.current = page.items[0] ? { first: page.items[0].id, rows: rows.length } : null;
      onOlder(before, page);
      setOlder('idle');
    } catch {
      setOlder('failed');
    }
  };
  useEffect(() => {
    const first = came.current && rows.find(({ item, repeats }) => [item, ...repeats].some((i) => i.id === came.current!.first));
    if (!first) return;
    const n = rows.length - came.current!.rows;
    came.current = null;
    if (n > 0) setAdded((isSingular(n) ? t.home.olderAddedOne : t.home.olderAddedMany).replace('{n}', String(n)));
    // Not from under an editor who opened a version meanwhile.
    if (openedId === null && openedDraft === null) focusRow(first.item.id);
    // Only a page added changes what this looks for.
  }, [history.pages]);

  // A day is named once, over its rows.
  const days: { heading: string; rows: HistoryRow[] }[] = [];
  for (const row of rows) {
    const heading = formatDayHeading(row.item.at, now);
    const last = days.at(-1);
    if (last?.heading === heading) last.rows.push(row);
    else days.push({ heading, rows: [row] });
  }
  // The draft was the reader's own save if the form is past the version the history was read with.
  const savedBy = draft && draft.version === version && people.savedBy?.version === version ? people.savedBy.name : null;

  return (
    <Dialog
      title={opened ? h.versionOf.replace('{when}', versionTime(opened.item.at, now)) : openedDraft ? draftName(openedDraft, now) : h.title}
      sub={opened ? who(opened.item) : openedDraft ? (replacedBy(openedDraft) ?? sub) : sub}
      shape="panel"
      back={isOpen ? { label: h.title, onBack: back, titled: true } : undefined}
      onClosed={onClosed}
      returnFocus={returnFocus}
      testId="history-panel"
    >
      {(_close, lock) => (
        <>
          <section ref={list} aria-label={h.title} className="hist" hidden={isOpen}>
            {kept.length > 0 ? (
              <div className="hist-day" data-testid="replaced-drafts">
                <h3>{h.replaced.title}</h3>
                <ul>
                  {kept.map((draft) => (
                    <ReplacedRow key={draft.id} draft={draft} now={now} onOpen={openDraft} />
                  ))}
                </ul>
              </div>
            ) : null}
            {rows.length === 0 ? (
              <p className="text-sm text-muted">{h.empty}</p>
            ) : (
              days.map((day) => (
                <div key={day.heading} className="hist-day">
                  <h3>{day.heading}</h3>
                  <ol>
                    {day.rows.map((row) => (
                      <Row
                        key={row.item.id}
                        row={row}
                        fields={fields}
                        who={whoAndHow}
                        state={row === rows[0] ? state : null}
                        confirmed={row === rows[1] ? confirmedBefore : null}
                        onSite={onSite.get(row.item.id) ?? null}
                        now={now}
                        onOpen={open}
                      />
                    ))}
                  </ol>
                </div>
              ))
            )}
            {older === 'failed' ? (
              <Notice tone="error" role="alert">
                {t.trash.failed}
              </Notice>
            ) : null}
            {history.next ? (
              // While it reads it stays where it is and does nothing, so the focus stays on it.
              <Button className="hist-older" aria-disabled={older === 'reading' || undefined} aria-busy={older === 'reading' || undefined} onClick={() => void readOlder()}>
                {older === 'reading' ? <span className="spin" aria-hidden="true" /> : null}
                {h.older}
              </Button>
            ) : null}
            <p role="status" className="sr-only">
              {added}
            </p>
            {/* The page behind is inert while the panel is open, and the entry is in hand: beside it, in a new tab. */}
            <p className="hist-guide">
              <HelpLink topic="history" newTab />
            </p>
          </section>
          {opened && isVersion(opened.item) ? (
            <>
              {opened === rows[0] && state ? <StatePill state={state} /> : null}
              {onSite.has(opened.item.id) ? <p className="vc-note" data-testid="version-on-site">{onSite.get(opened.item.id)}</p> : null}
              <VersionComparison
                key={opened.item.id}
                tenantSlug={tenantSlug}
                entryId={entryId}
                version={opened.item}
                repeats={opened.repeats.map((item) => item.revision_id)}
                fields={fields}
                site={items[0]?.action === 'unpublish' ? 'withdrawn' : state?.kind === 'confirmed' ? 'proven' : 'unproven'}
                siteRevision={items[0]?.revision_id}
                savedBy={savedBy}
                draft={draft}
                settle={settle}
                unsaved={unsaved}
                blocked={blocked}
                publishing={publishing}
                onBusyChange={lock}
                onRestored={onRestored}
                onFetchField={onFetchField}
              />
            </>
          ) : openedDraft ? (
            <ReplacedComparison
              key={openedDraft.id}
              tenantSlug={tenantSlug}
              entryId={entryId}
              copy={openedDraft}
              fields={fields}
              settle={settle}
              unsaved={unsaved}
              blocked={blocked}
              publishing={publishing}
              onBusyChange={lock}
              onTaken={onTaken}
            />
          ) : null}
        </>
      )}
    </Dialog>
  );
}

/** „Uppkastið frá 27. des. kl. 13:58“: by when it was last saved. */
const draftName = (draft: ReplacedDraft, now: Date): string => h.replaced.row.replace('{when}', versionTime(draft.saved_at, now));

/** What replaced it, for what an editor does; null for anything else. */
const replacedBy = ({ reason }: ReplacedDraft): string | null =>
  reason === 'restore' ? h.replaced.byRestore : reason === 'conflict' ? h.replaced.byConflict : reason === 'take_back' ? h.replaced.byTakeBack : null;

/** A replaced draft's row: one button, with why it was replaced and how long it is kept. */
function ReplacedRow({ draft, now, onOpen }: { draft: ReplacedDraft; now: Date; onOpen: (draft: ReplacedDraft) => void }) {
  const by = replacedBy(draft);
  return (
    <li className="rev" data-draft="" data-testid="replaced-draft">
      <button type="button" className="rev-open" data-row={draft.id} onClick={() => onOpen(draft)}>
        <span className="rev-says">
          <span className="rev-what">
            <span>
              <span>{draftName(draft, now)}</span>
            </span>
          </span>
          {by ? <span className="rev-note">{by}</span> : null}
          <span className="rev-note">{h.replaced.until.replace('{when}', versionTime(draft.expires_at, now))}</span>
        </span>
        <Icon name="chevronRight" />
      </button>
    </li>
  );
}

/** Something to open: a publication, with its version. */
const isVersion = (item: HistoryItem): item is HistoryItem & { revision_id: string } => item.action === 'publish' && item.revision_id !== null;

const StatePill = ({ state }: { state: NewestState }) => (
  <StatusBadge tone={state.tone} data-testid="version-state">
    {state.label}
  </StatusBadge>
);

type RowProps = {
  row: HistoryRow;
  fields: readonly FieldDescriptor[];
  who: (item: HistoryItem) => string;
  /** The newest row's: what the site is known to show of it. */
  state: NewestState | null;
  /** The row under an unproven newest one: when it was last confirmed. */
  confirmed: string | null;
  /** When it was on the site, where that is known. */
  onSite: string | null;
  now: Date;
  onOpen: (id: string) => void;
};

/**
 * One row: when, what changed and who, and the site's state where it is the newest. A version is one
 * button, named by its time and described by what the row says; its repeats open in place under it. A
 * withdrawal has nothing to open.
 */
function Row({ row, fields, who, state, confirmed, onSite, now, onOpen }: RowProps) {
  const { item, repeats } = row;
  const id = useId();
  const note = state?.detail ? <span className="rev-note">{state.detail}</span> : null;
  const says = (
    <span id={id} className="rev-says">
      <span className="rev-what">
        {item.action === 'unpublish' ? <Icon name="eyeOff" /> : null}
        <span>
          {whatHappened(item, fields, now).map((part, i) => (
            <span key={i} data-quiet={part.quiet ? '' : undefined}>
              {part.text}
            </span>
          ))}
        </span>
      </span>
      <span className="rev-by" data-testid="revision-by">
        {who(item)}
      </span>
      {item.action === 'unpublish' ? note : null}
      {state ? <StatePill state={state} /> : null}
      {item.action === 'publish' ? note : null}
      {onSite ? <span className="rev-note" data-testid="on-site">{onSite}</span> : null}
      {confirmed ? (
        <span className="rev-note rev-confirmed">
          <Icon name="check" />
          {h.lastConfirmed.replace('{when}', siteTime(confirmed, now))}
        </span>
      ) : null}
    </span>
  );
  return (
    <li data-testid="revision" className="rev" {...(isVersion(item) ? {} : { 'data-off': '', 'data-row': item.id, tabIndex: -1 })}>
      <time className="num" dateTime={item.at}>
        {formatTime(item.at)}
      </time>
      {isVersion(item) ? (
        <button type="button" className="rev-open" data-row={item.id} aria-label={h.open.replace('{when}', versionTime(item.at, now))} aria-describedby={id} onClick={() => onOpen(item.id)}>
          {says}
          <Icon name="chevronRight" />
        </button>
      ) : (
        says
      )}
      {repeats.length > 0 ? <Repeats row={row} who={who} now={now} /> : null}
    </li>
  );
}

/** „Birt aftur óbreytt …“: the identical publications of a version, opened in place, each with its time and who. */
function Repeats({ row, who, now }: Pick<RowProps, 'row' | 'who' | 'now'>) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="rev-again">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <Icon name="repeat" />
        <span>{repeatsLine(row, now)}</span>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} />
      </button>
      <ul id={id} hidden={!open}>
        {row.repeats.map((item) => (
          <li key={item.id} data-testid="repeat">
            <time className="num" dateTime={item.at}>
              {repeatTime(item.at, row.item.at, now)}
            </time>
            <span>{who(item)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

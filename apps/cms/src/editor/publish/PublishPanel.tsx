'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { PublishPreparation } from '@/editor/autosave';
import { requestPublishAction, requestUnpublishAction, type PublishActionResult } from '@/app/(editor)/t/[tenant]/publish-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import { nextPollDelay } from './poll-schedule';
import { answers, displayState, IN_PROGRESS, isFinal, PUBLICATION_STATUS_COLUMNS, refusedEntryIds, type DisplayState, type PublicationStatusRow } from './status';

/** The panel's usual interval between status reads; the schedule is `nextPollDelay` (Phase 5, P1). */
export { POLL_MS } from './poll-schedule';

/** Where the form puts its save status below 1024 px, beside the publication state in the pinned bar. */
export const PANEL_SAVE_SLOT_ID = 'pub-save-slot';

type Props = {
  entryId: string;
  /** The draft version the editor last saw (the autosave's): a publish request carries it. */
  version: number;
  /** True while the form cannot publish what is on the screen (a save conflict, a lost session). */
  disabled?: boolean;
  /** The entry has a published revision now (the entry's `status` is published or changed). */
  initiallyPublished: boolean;
  /**
   * The draft version that is published now (`published_draft_version`), or null. When the draft's
   * `version` has moved past it and its content is not the published revision's, a live entry
   * reads "Óbirtar breytingar", not "Birt á vef ✓".
   */
  publishedVersion?: number | null;
  /**
   * The page found the draft's content, at `version`, to be the published revision's although its
   * version is newer (`api.entry_detail` says 'published'): an edit undone. False when unknown.
   */
  initiallySameAsPublished?: boolean;
  /** The type's field labels by key, to name the fields a validation failure is about. */
  fieldLabels: Readonly<Record<string, string>>;
  /**
   * The entry's `api.publication_status` row as the page read it on the server (null: none), so the
   * panel opens with its state instead of "Sæki stöðu…". Undefined when it was not read: the panel
   * reads it first, as before. Either way the panel then reads it itself until the state is final.
   */
  initialStatus?: PublicationStatusRow | null;
  publish?: typeof requestPublishAction;
  /**
   * The form's autosave, asked before a publish request (2026-12-11): it saves what is pending or
   * in flight and answers the version the server acknowledged, holding later edits until
   * `release()`; or it refuses (a failed save, a conflict, a lost session), and nothing is sent.
   * Without it the request carries `version`.
   */
  prepare?: () => Promise<PublishPreparation>;
  unpublish?: typeof requestUnpublishAction;
  /** The entry's tenant, for the status read: with it the view reads that tenant's deliveries only. */
  tenantId?: string;
  loadStatus?: (entryId: string, tenantId?: string) => Promise<PublicationStatusRow | null>;
  /**
   * The entry's `published_draft_version` now. Read when a publish this panel did not send settles
   * (the page was opened while it was on its way): the version the page was rendered with is stale.
   */
  loadPublishedVersion?: (entryId: string) => Promise<number | null>;
  /**
   * The entry's draft version and status by content from `api.entry_detail`, read after each save
   * that leaves the version past the published one: whether the content is the published one again.
   */
  loadDraftStatus?: (entryId: string) => Promise<DraftStatus>;
  /** Titles of entries by id, to name the references a refused publish was about. */
  loadTitles?: (ids: readonly string[]) => Promise<Record<string, string | null>>;
  /**
   * Told whether the entry is on the site now, or a request is on its way there (H2: „Eyða" then
   * says the entry is also taken off the site). Before the first status read: as the page read it.
   */
  onSiteChange?: (onSite: boolean) => void;
  /** Shown at the panel's foot: the preview button. */
  children?: ReactNode;
};

/** The way to the site, as three segments under the status; only the steps that are on the way there have one. */
const TRACKS: Readonly<Record<string, readonly [string, string, string]>> = {
  [t.publish.inProgress]: ['now', '', ''],
  [t.publish.revalidated]: ['on', 'now', ''],
  [t.publish.notConfirmedRetrying]: ['on', 'on', 'now'],
  [t.publish.live]: ['go', 'go', 'go'],
};

/** The entry's row of `api.publication_status`, read with the editor's own session (RLS). */
async function loadPublicationStatus(entryId: string, tenantId?: string): Promise<PublicationStatusRow | null> {
  const query = createBrowserEditorClient().from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('entry_id', entryId);
  // The tenant narrows nothing the entry does not: it lets the view read one tenant's deliveries.
  const { data, error } = await (tenantId === undefined ? query : query.eq('tenant_id', tenantId)).maybeSingle();
  if (error) throw new Error(`publication_status: ${error.code}`);
  return (data as PublicationStatusRow | null) ?? null;
}

/** The entry's `published_draft_version` from `api.entry_detail`, read with the editor's own session (RLS). */
async function loadEntryPublishedVersion(entryId: string): Promise<number | null> {
  const { data, error } = await createBrowserEditorClient().from('entry_detail').select('published_draft_version').eq('id', entryId).maybeSingle();
  if (error) throw new Error(`entry_detail: ${error.code}`);
  if (!data) throw new Error('entry_detail: no row');
  return (data as { published_draft_version: number | null }).published_draft_version;
}

/** The draft version `api.entry_detail` read, and the entry's status by content at that version. */
export type DraftStatus = { draftVersion: number; status: string | null };

/** The entry's draft version and status from `api.entry_detail`, read with the editor's own session (RLS). */
async function loadEntryDraftStatus(entryId: string): Promise<DraftStatus> {
  const { data, error } = await createBrowserEditorClient().from('entry_detail').select('draft_version, status').eq('id', entryId).maybeSingle();
  if (error) throw new Error(`entry_detail: ${error.code}`);
  if (!data) throw new Error('entry_detail: no row');
  const row = data as { draft_version: number; status: string | null };
  return { draftVersion: row.draft_version, status: row.status };
}

/** The titles of the given entries from `api.entry_list`, read with the editor's own session (RLS). */
async function loadEntryTitles(ids: readonly string[]): Promise<Record<string, string | null>> {
  const { data, error } = await createBrowserEditorClient().from('entry_list').select('id, title').in('id', [...ids]);
  if (error) throw new Error(`entry_list: ${error.code}`);
  return Object.fromEntries(((data ?? []) as { id: string; title: string | null }[]).map((row) => [row.id, row.title]));
}

/**
 * The state's width follows its label (docs/editor-craft.md section 1): below 1024 px the
 * state is as wide as its label, and a new label's width is reached by a transition from the width
 * it had, where `interpolate-size: allow-keywords` lets a length run to `auto` (globals.css,
 * `.state`). Elsewhere, on the first render and from 1024 px up (full width), it changes at once.
 * The width it has is followed with a ResizeObserver, so a resize in between is no jump.
 */
function useStateWidth(head: RefObject<HTMLElement | null>, label: string) {
  const width = useRef<number | null>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    const element = head.current?.querySelector<HTMLElement>('.state');
    if (!element || typeof ResizeObserver === 'undefined') return;
    width.current = element.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      width.current = element.getBoundingClientRect().width;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [head]);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const element = head.current?.querySelector<HTMLElement>('.state');
    const from = width.current;
    if (!element || from === null || typeof CSS === 'undefined' || !CSS.supports?.('interpolate-size', 'allow-keywords')) return;
    const to = element.getBoundingClientRect().width;
    if (Math.abs(to - from) < 1) return;
    // Back to the width it had without a transition of its own (globals.css's list without width,
    // so the new state's colours still settle), then on to the new label's.
    element.dataset.morph = '';
    element.style.transitionProperty = 'background-color, border-color, color, box-shadow';
    element.style.width = `${from}px`;
    void element.offsetWidth;
    element.style.transitionProperty = '';
    element.style.width = '';
    const done = window.setTimeout(() => delete element.dataset.morph, 400);
    return () => {
      window.clearTimeout(done);
      delete element.dataset.morph;
    };
  }, [head, label]);
}

const requestNotice = (result: Exclude<PublishActionResult, { requestId: string }>['error']): string => {
  switch (result) {
    case 'version_conflict':
      return t.publish.superseded;
    case 'auth':
      return t.editor.signedOut;
    case 'tenant_inactive':
      return t.tenant.inactiveBody;
    case 'not_published':
      return t.publish.notPublished;
    default:
      return t.publish.requestFailed;
  }
};

/**
 * Publish and unpublish for one entry, and its publication state (spec §7.4). After a request, and
 * on load, the entry's latest request is read until its state is final, on `nextPollDelay`'s
 * schedule: often while a request of this panel's is due to finish, less often after, never while the
 * tab is hidden, and backing off after failed reads (Phase 5, P1). One read at a time: the next is
 * scheduled only once the last has answered, and a run that was replaced (a new request, another
 * entry, the panel gone) applies nothing it reads.
 */
export function PublishPanel({
  entryId,
  version,
  disabled = false,
  initiallyPublished,
  publishedVersion: initialPublishedVersion = null,
  initiallySameAsPublished = false,
  fieldLabels,
  publish = requestPublishAction,
  prepare,
  unpublish = requestUnpublishAction,
  tenantId,
  loadStatus = loadPublicationStatus,
  loadTitles = loadEntryTitles,
  loadPublishedVersion = loadEntryPublishedVersion,
  loadDraftStatus = loadEntryDraftStatus,
  onSiteChange,
  initialStatus,
  children,
}: Props) {
  const [row, setRow] = useState<PublicationStatusRow | null>(initialStatus ?? null);
  // False until a status read has answered, the page's or the panel's own: until then nothing is
  // claimed (probe §14, 10).
  const [loaded, setLoaded] = useState(initialStatus !== undefined);
  // "Taka af vef" asks first (Einar, 2026-11-16).
  const [asking, setAsking] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [published, setPublished] = useState(initiallyPublished);
  const [publishedVersion, setPublishedVersion] = useState<number | null>(initialPublishedVersion);
  // The draft version this panel's own publish request carried.
  const sentVersionRef = useRef<number | null>(null);
  const [titles, setTitles] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // The request this panel just made: until the view shows it, the state is "Í birtingu…".
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const [pollRun, setPollRun] = useState(0);
  // When this panel's own last request was answered (Date.now()), for the run `send` starts; the run
  // takes it, so no later run reuses it.
  const requestedAtRef = useRef<number | null>(null);
  const awaitingRef = useRef(awaiting);
  awaitingRef.current = awaiting;
  const labelsRef = useRef(fieldLabels);
  labelsRef.current = fieldLabels;
  const loadPublishedVersionRef = useRef(loadPublishedVersion);
  loadPublishedVersionRef.current = loadPublishedVersion;
  const loadDraftStatusRef = useRef(loadDraftStatus);
  loadDraftStatusRef.current = loadDraftStatus;
  // The draft version the server last found to hold the published content although its version is
  // newer (an edit undone: Einar's report of 2026-12-03), or null. The database decides by content
  // (20261203120000_status_by_content); the panel only asks it after each save.
  const [sameAsPublishedAt, setSameAsPublishedAt] = useState<number | null>(initiallySameAsPublished ? version : null);
  const askedAt = useRef<number | null>(initiallySameAsPublished ? version : null);
  useEffect(() => {
    if (publishedVersion === null || version === publishedVersion || askedAt.current === version) return;
    askedAt.current = version;
    let live = true;
    loadDraftStatusRef.current(entryId)
      .then((read) => {
        // A read of another version (a later save, or another tab's) says nothing about this one.
        if (live && read.draftVersion === version && read.status === 'published') setSameAsPublishedAt(version);
      })
      .catch(() => {
        // Unread, nothing is claimed: the entry reads "Óbirtar breytingar" as before, and the next
        // save asks again.
        if (askedAt.current === version) askedAt.current = null;
      });
    return () => {
      live = false;
    };
  }, [entryId, version, publishedVersion]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // True while no read is in flight or scheduled because the tab is hidden: becoming visible reads
    // at once. Only set when nothing else is pending, so a read can never start twice.
    let parked = false;
    let failures = 0;
    const startedAt = Date.now();
    // The request this run was started for (`send` sets it just before), read once: any other run
    // (another entry, a new loader) reads on the page-load schedule.
    const requestedAt = requestedAtRef.current;
    requestedAtRef.current = null;
    const hidden = () => document.visibilityState === 'hidden';
    const schedule = () => {
      if (hidden()) {
        parked = true;
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        if (hidden()) parked = true;
        else void tick();
      }, nextPollDelay({ now: Date.now(), requestedAt, startedAt, failures }));
    };
    const onVisibility = () => {
      if (cancelled || !parked || hidden()) return;
      parked = false;
      void tick();
    };
    const tick = async () => {
      let next: PublicationStatusRow | null | undefined;
      try {
        next = await loadStatus(entryId, tenantId);
      } catch {
        next = undefined;
      }
      if (cancelled) return;
      const waitingFor = awaitingRef.current;
      const settled =
        next === null
          ? waitingFor === null
          : next !== undefined && answers(next, waitingFor) && isFinal(displayState(next, { fieldLabels: labelsRef.current }));
      // The version a settled committed publish made the published one. The worker publishes
      // exactly the version a request carried (§6.2), so for this panel's own request that is the
      // version it sent. Any other (one on its way when the page was opened, or one the view shows
      // in place of this panel's) is read again: the version the page was rendered with may be
      // older, and a "Birt á vef ✓" over unpublished edits is the false success of §7.4.
      let settledVersion: number | null | undefined;
      if (settled && next && next.status === 'committed' && next.action === 'publish') {
        if (waitingFor !== null && next.request_id === waitingFor && sentVersionRef.current !== null) {
          settledVersion = sentVersionRef.current;
        } else {
          try {
            settledVersion = await loadPublishedVersionRef.current(entryId);
          } catch {
            // Nothing is claimed until it can be read: the row is not shown, and is read again.
            next = undefined;
          }
          if (cancelled) return;
        }
      }
      setLoadFailed(next === undefined);
      if (next !== undefined) {
        setRow(next);
        setLoaded(true);
      }
      if (settled && next !== undefined) {
        if (next && next.status === 'committed') {
          setPublished(next.action === 'publish');
          if (next.action === 'unpublish') setPublishedVersion(null);
          else if (settledVersion !== undefined) setPublishedVersion(settledVersion);
        }
        return;
      }
      failures = next === undefined ? failures + 1 : 0;
      schedule();
    };
    document.addEventListener('visibilitychange', onVisibility);
    // A hidden tab reads nothing, its first read included (an entry opened in a background tab, a
    // request answered after the editor left the tab): it reads once it is shown.
    if (hidden()) parked = true;
    else void tick();
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [entryId, tenantId, loadStatus, pollRun]);

  // The autosave's hold on later edits while this panel's publish request is decided.
  const releaseRef = useRef<(() => void) | null>(null);
  const releaseHold = useCallback(() => {
    releaseRef.current?.();
    releaseRef.current = null;
  }, []);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releaseHold();
    };
  }, [releaseHold]);
  // One click at a time, also before React has re-rendered the button disabled.
  const sendingRef = useRef(false);
  const send = useCallback(
    async (call: () => Promise<PublishActionResult>, sentVersion: number | null, release: (() => void) | null = null) => {
      setBusy(true);
      setNotice(null);
      try {
        const result = await call();
        if ('requestId' in result) {
          releaseHold();
          releaseRef.current = release;
          release = null;
          sentVersionRef.current = sentVersion;
          requestedAtRef.current = Date.now();
          setAwaiting(result.requestId);
          awaitingRef.current = result.requestId;
          setPollRun((n) => n + 1);
        } else {
          setNotice(requestNotice(result.error));
        }
      } catch {
        setNotice(t.publish.requestFailed);
      } finally {
        release?.(); // no request was made: nothing to hold edits for
        setBusy(false);
      }
    },
    [releaseHold],
  );
  const publishNow = useCallback(async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      if (!prepare) {
        await send(() => publish(entryId, version), version);
        return;
      }
      setBusy(true);
      setNotice(null);
      let prepared: PublishPreparation;
      try {
        prepared = await prepare();
      } catch {
        prepared = { ok: false };
      }
      if (prepared.ok && !mountedRef.current) {
        prepared.release(); // the page was left while it saved: nothing is requested
        return;
      }
      if (!prepared.ok) {
        // The form's save notice says why (a failed save, a conflict, a lost session).
        setBusy(false);
        return;
      }
      const saved = prepared.version;
      await send(() => publish(entryId, saved), saved, prepared.release);
    } finally {
      sendingRef.current = false;
    }
  }, [prepare, send, publish, entryId, version]);

  const answering = row && answers(row, awaiting) ? row : null;
  // The worker has decided this panel's request (committed or not): later edits may be saved again.
  const decided = answering !== null && answering.status !== 'pending' && answering.status !== 'validating';
  useEffect(() => {
    if (decided) releaseHold();
  }, [decided, releaseHold]);
  // A refused publish names its references by title (A10): read once per refused request.
  const refused = refusedEntryIds(answering);
  const refusedKey = answering && refused.length > 0 ? `${answering.request_id}:${refused.join(',')}` : null;
  useEffect(() => {
    if (refusedKey === null) return;
    let live = true;
    loadTitles(refusedKey.slice(refusedKey.indexOf(':') + 1).split(','))
      .then((found) => live && setTitles((known) => ({ ...known, ...found })))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [refusedKey, loadTitles]);

  const shown = answering ? displayState(answering, { fieldLabels, entryTitles: titles }) : null;
  const requestState = shown ?? (awaiting !== null ? IN_PROGRESS : null);
  // The sweep's own check of an entry published before its site was connected is no request of the
  // editor's: it keeps being polled, but holds back neither button.
  const inFlight = busy || (requestState !== null && !isFinal(requestState) && !requestState.reconciling);
  // Live, but the draft has saved changes since the published version (probe §14, 11), unless the
  // database found its content to be the published content again (an edit undone).
  const state: DisplayState | null =
    requestState?.tone === 'ok' && publishedVersion !== null && version !== publishedVersion && sameAsPublishedAt !== version
      ? { label: t.publish.changed, tone: 'warning', detail: t.publish.changedDetail }
      : requestState;
  const onSite = published || inFlight;
  useEffect(() => {
    onSiteChange?.(onSite);
  }, [onSite, onSiteChange]);

  const track = state ? TRACKS[state.label] : undefined;
  const label = state?.label ?? (loaded ? t.publish.none : t.publish.loading);
  const head = useRef<HTMLDivElement>(null);
  useStateWidth(head, label);
  // "Birt á vef" has a check in the dot's place. It draws only when this panel saw the state become
  // live during this visit, never on load: the label it showed first is remembered, and each new one.
  const shownLabel = state?.label ?? null;
  const [seen, setSeen] = useState<{ label: string | null; draw: boolean }>({ label: shownLabel, draw: false });
  if (shownLabel !== null && shownLabel !== seen.label) {
    setSeen({ label: shownLabel, draw: shownLabel === t.publish.live && seen.label !== null });
  }
  const check = shownLabel === t.publish.live ? (seen.draw ? 'draw' : 'still') : undefined;
  // A question left open closes when a request starts or the entry is no longer published.
  useEffect(() => {
    if (inFlight || !published) setAsking(false);
  }, [inFlight, published]);
  const unpublishControl = (placement: string) =>
    published ? (
      <Unpublish
        className={placement}
        asking={asking}
        disabled={inFlight}
        ask={() => setAsking(true)}
        cancel={() => setAsking(false)}
        confirm={() => void send(() => unpublish(entryId), null)}
      />
    ) : null;

  return (
    <>
      <section aria-labelledby="publish-heading" className="card pub" data-tone={state?.tone ?? 'none'}>
        <h2 id="publish-heading">{t.publish.heading}</h2>
        <div ref={head} className="pub-head">
          {/* Not role="status": the form's save status is the page's one status region. */}
          <StatusBadge as="p" look="state" tone={state?.tone ?? 'neutral'} check={check} data-testid="publish-state" data-tone={state?.tone ?? 'none'} aria-live="polite">
            {label}
          </StatusBadge>
          {/* Below 1024 px the form's save status is shown here, in the pinned bar (EntryForm). */}
          <div id={PANEL_SAVE_SLOT_ID} className="pub-save" />
        </div>
        {track ? (
          <div className="track" aria-hidden="true">
            {track.map((step, index) => (
              <i key={index} className={step} />
            ))}
          </div>
        ) : null}
        {state?.lines ? (
          <ul data-testid="publish-lines" className="text-sm">
            {state.lines.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        ) : null}
        {state?.detail ? (
          <p data-testid="publish-detail" className="pub-detail text-sm text-muted">
            {state.detail}
          </p>
        ) : null}
        {loadFailed ? <Notice role="note">{t.publish.statusUnavailable}</Notice> : null}
        {notice ? (
          <Notice tone="error" role="alert">
            {notice}
          </Notice>
        ) : null}
        <div className="pub-acts">
          <div className={published ? 'btns' : 'btns one'}>
            <Button variant="primary" disabled={disabled || inFlight} onClick={() => void publishNow()}>
              {t.publish.publish}
            </Button>
            {unpublishControl('unpub-in')}
          </div>
          {children}
        </div>
      </section>
      {/* Below 1024 px "Taka af vef" is not in the pinned bar but after the form (Einar, 2026-11-16). */}
      {published ? <div className="card unpub-out">{unpublishControl('')}</div> : null}
    </>
  );
}

type UnpublishProps = { className: string; asking: boolean; disabled: boolean; ask: () => void; cancel: () => void; confirm: () => void };

/**
 * "Taka af vef", and the question it asks first. The panel renders it twice, in the card and after
 * the form, and CSS shows one per width; both read the panel's one `asking`. The question takes the
 * focus on "Hætta við"; cancelling gives it back to "Taka af vef". A hidden copy cannot take focus.
 */
function Unpublish({ className, asking, disabled, ask, cancel, confirm }: UnpublishProps) {
  const box = useRef<HTMLDivElement>(null);
  const questionId = useId();
  const was = useRef(asking);
  useEffect(() => {
    const buttons = box.current?.querySelectorAll('button');
    if (asking && !was.current) buttons?.[1]?.focus();
    if (!asking && was.current && (document.activeElement === null || document.activeElement === document.body)) buttons?.[0]?.focus();
    was.current = asking;
  }, [asking]);
  if (!asking) {
    return (
      <div ref={box} className={`unpub ${className}`.trim()}>
        <Button variant="danger" disabled={disabled} onClick={ask}>
          {t.publish.unpublish}
        </Button>
      </div>
    );
  }
  return (
    <div ref={box} className={`unpub unpub-ask ${className}`.trim()} role="group" aria-labelledby={questionId}>
      <p id={questionId} className="text-sm">
        {t.publish.unpublishConfirm}
      </p>
      <div className="btns">
        <Button variant="danger" disabled={disabled} onClick={confirm}>
          {t.publish.unpublishConfirmButton}
        </Button>
        <Button onClick={cancel}>{t.publish.cancel}</Button>
      </div>
    </div>
  );
}

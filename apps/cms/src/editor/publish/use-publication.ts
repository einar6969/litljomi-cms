'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { PublishPreparation } from '@/editor/autosave';
import { requestPublishAction, requestRedeliverAction, requestUnpublishAction, type PublishActionResult, type PublishAsk } from '@/app/(editor)/t/[tenant]/publish-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { publishRefusalOf } from '../friction';
import { usePolled } from '../media/use-polled';
import { reportPublishRefused } from '../report-friction';
import { nextPollDelay } from './poll-schedule';
import { answers, displayState, endedBeforeCommit, IN_PROGRESS, isFinal, PUBLICATION_STATUS_COLUMNS, refusedEntryIds, type DisplayState, type PublicationStatusRow, type RequestAction } from './status';

export type PublicationOptions = {
  /** Null: a new entry that isn't made yet (WR-12). Nothing is read of it; `prepare` makes it, and says which it is. */
  entryId: string | null;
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
   * page opens with its state instead of "Sæki stöðu…". Undefined when it was not read: the page
   * reads it first, as before. Either way the page then reads it itself until the state is final.
   */
  initialStatus?: PublicationStatusRow | null;
  /**
   * The entry's last committed request as the page read it (`api.entry_history`'s `site`; null: none
   * was ever committed), for when the newest request ended before its commit. Undefined when it was not read.
   */
  initialSite?: PublicationStatusRow | null;
  /**
   * Reads that request again (decision 111.4): when a request sent from this page ends before its commit,
   * and on until its state is final. Without it the site is then unknown, for a caller that doesn't show it.
   */
  loadSite?: (entryId: string, tenantId?: string) => Promise<PublicationStatusRow | null>;
  publish?: typeof requestPublishAction;
  /**
   * The form's autosave, asked before a publish request (2026-12-11): it saves what is pending or
   * in flight and answers the version the server acknowledged, holding later edits until
   * `release()`; or it refuses (a failed save, a conflict, a lost session), and nothing is sent.
   * Without it the request carries `version`.
   */
  prepare?: () => Promise<PublishPreparation>;
  unpublish?: (entryId: string) => Promise<PublishActionResult>;
  /** „Reyna aftur“ at the site line: what is published, sent again (decision 107.4). */
  redeliver?: (entryId: string, publishedVersion: number) => Promise<PublishActionResult>;
  /** The entry's tenant, for the status read: with it the view reads that tenant's deliveries only. */
  tenantId?: string;
  loadStatus?: (entryId: string, tenantId?: string) => Promise<PublicationStatusRow | null>;
  /**
   * The entry's `published_draft_version` now. Read when a publish this page did not send settles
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
  /** Told when a publish settled what a copied entry still had to have looked over (WR-10). */
  onCopiedConfirmed?: () => void;
};

/** The way to the site, as three segments under the status; only the steps that are on the way there have one. */
export const TRACKS: Readonly<Record<string, readonly [string, string, string]>> = {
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
 * What the editor is asked before a publish goes on: the saved draft at `version` holds a placeholder (WR-17),
 * or what came with a copy and nobody has looked over (WR-10), or both. `id` tells one asking from the next;
 * `returnFocus` is the control the publish was asked from.
 */
export type PublishQuestion = Omit<PublishAsk, 'ask'> & { id: number; returnFocus: RefObject<HTMLElement | null> };

const requestNotice = (result: Extract<PublishActionResult, { error: unknown }>['error']): string => {
  switch (result) {
    case 'version_conflict':
      return t.publish.superseded;
    case 'address_changed':
      return t.address.changedPublish;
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

/** What `usePublication` gives the controls that show and change an entry's publication. */
export type Publication = {
  /** The state shown, as `displayState` gives it (or "Óbirtar breytingar"); null before one is known. */
  state: DisplayState | null;
  /**
   * The state of the request alone, as `displayState` gives it (IN_PROGRESS while this page's own request
   * has no row yet), not folded with the draft's changes: what the publishing controls read the site by.
   */
  request: DisplayState | null;
  /** The state's label, or "Ekki birt" / "Sæki stöðu…" before there is one. */
  label: string;
  /** The way to the site while a request is on it (TRACKS). */
  track: readonly [string, string, string] | undefined;
  /** "Birt á vef"'s check: drawn only when this page saw the entry go live, still otherwise. */
  check: 'draw' | 'still' | undefined;
  /** The request this page's state answers (its row), for what a refusal names; null before one. */
  answering: PublicationStatusRow | null;
  /** Titles of the entries a refused publish referred to, by id, as read for it. */
  titles: Readonly<Record<string, string | null>>;
  /** The status could not be read the last time. */
  loadFailed: boolean;
  /** Why the last request could not be sent, or null. */
  notice: string | null;
  /** The entry has a published revision now. */
  published: boolean;
  /** The saved draft differs from the published revision, whatever `state` has to say of the last request. */
  changed: boolean;
  /** A request is being sent or is on its way: no control may start another. */
  inFlight: boolean;
  /** Being sent, or not yet committed: only this holds back the publishing controls' action. */
  publishing: boolean;
  /** What is being sent or not yet committed is a send again, not a publish of the draft. */
  redelivering: boolean;
  /** A status read has answered (the server's or this page's). */
  loaded: boolean;
  /** The last committed request, decided or not; null when none is known, and from a send until its answer. */
  siteRow: PublicationStatusRow | null;
  /** The draft version that is published now, as this page knows it; null when none is. */
  publishedVersion: number | null;
  /**
   * Saves what is pending (`prepare`), then asks to publish the version saved. When the server asks
   * first (`question`), nothing was requested: the answer is the editor's.
   */
  publishNow: (from?: HTMLElement) => Promise<void>;
  /**
   * The server asked before publishing (WR-17), for every control that publishes this entry: the bar,
   * „Birting“, an introduction's frame, the start page. Null when nothing is asked.
   */
  question: PublishQuestion | null;
  /** The editor chose to publish what was asked about: the same publish, naming the version as confirmed. */
  confirmQuestion: () => void;
  /** The question was closed without publishing; `id` is the asking that was closed, so a later one stays. */
  dismissQuestion: (id: number) => void;
  /** Asks to take the entry off the site. */
  unpublishNow: () => Promise<void>;
  /** Asks for what is published to be delivered again and proven, at the published version this page knows. */
  redeliverNow: () => Promise<void>;
  /** Reads the entry's state again: something this page did not ask for may have changed it (a set time that came). */
  readAgain: () => void;
};

/**
 * Publish and unpublish for one entry, and its publication state (spec §7.4). After a request, and
 * on load, the entry's latest request is read until its state is final, on `nextPollDelay`'s
 * schedule: often while a request of this page's is due to finish, less often after, never while the
 * tab is hidden, and backing off after failed reads (Phase 5, P1). One read at a time: the next is
 * scheduled only once the last has answered, and a run that was replaced (a new request, another
 * entry, the page gone) applies nothing it reads. One per entry page: every control that shows or
 * changes the entry's publication reads this one instance.
 */
export function usePublication({
  entryId,
  version,
  initiallyPublished,
  publishedVersion: initialPublishedVersion = null,
  initiallySameAsPublished = false,
  fieldLabels,
  publish = requestPublishAction,
  prepare,
  unpublish = requestUnpublishAction,
  redeliver = requestRedeliverAction,
  tenantId,
  loadStatus = loadPublicationStatus,
  loadTitles = loadEntryTitles,
  loadPublishedVersion = loadEntryPublishedVersion,
  loadDraftStatus = loadEntryDraftStatus,
  onSiteChange,
  onCopiedConfirmed,
  initialStatus,
  initialSite,
  loadSite,
}: PublicationOptions): Publication {
  const [row, setRow] = useState<PublicationStatusRow | null>(initialStatus ?? null);
  // The last committed request this page was told of, for when a later one ends before its commit and so
  // says nothing of the site (the status view shows only the newest). Undefined when it is not known:
  // it was not read, or this page has sent a request since, which may have changed it.
  const [committedRow, setCommittedRow] = useState<PublicationStatusRow | null | undefined>(() => (initialStatus?.status === 'committed' ? initialStatus : initialSite));

  // False until a status read has answered, the server's or this page's own: until then nothing is
  // claimed (probe §14, 10).
  const [loaded, setLoaded] = useState(initialStatus !== undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [published, setPublished] = useState(initiallyPublished);
  const [publishedVersion, setPublishedVersion] = useState<number | null>(initialPublishedVersion);
  // The draft version this page's own publish request carried.
  const sentVersionRef = useRef<number | null>(null);
  const [titles, setTitles] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  // What is being sent, and what this page's own request asks: a send again is no publish of the draft.
  const [sending, setSending] = useState<RequestAction | null>(null);
  const [awaitingAction, setAwaitingAction] = useState<RequestAction | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // WR-17: what the server asked before publishing, until the editor answers.
  const [question, setQuestion] = useState<PublishQuestion | null>(null);
  const questionId = useRef(0);
  const askedFrom = useRef<HTMLElement | null>(null);
  // What is known of the site as it was shown before a send, for an answer that sent nothing (below).
  const siteRef = useRef<PublicationStatusRow | null | undefined>(undefined);
  // The request this page just made: until the view shows it, the state is "Í birtingu…".
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const [pollRun, setPollRun] = useState(0);
  // When this page's own last request was answered (Date.now()), for the run `send` starts; the run
  // takes it, so no later run reuses it.
  const requestedAtRef = useRef<number | null>(null);
  const awaitingRef = useRef(awaiting);
  awaitingRef.current = awaiting;
  const copiedRef = useRef(onCopiedConfirmed);
  copiedRef.current = onCopiedConfirmed;
  const labelsRef = useRef(fieldLabels);
  labelsRef.current = fieldLabels;
  const loadPublishedVersionRef = useRef(loadPublishedVersion);
  loadPublishedVersionRef.current = loadPublishedVersion;
  const loadDraftStatusRef = useRef(loadDraftStatus);
  loadDraftStatusRef.current = loadDraftStatus;
  // The draft version the server last found to hold the published content although its version is
  // newer (an edit undone: Einar's report of 2026-12-03), or null. The database decides by content
  // (20261203120000_status_by_content); the page only asks it after each save.
  const [sameAsPublishedAt, setSameAsPublishedAt] = useState<number | null>(initiallySameAsPublished ? version : null);
  const askedAt = useRef<number | null>(initiallySameAsPublished ? version : null);
  useEffect(() => {
    if (entryId === null || publishedVersion === null || version === publishedVersion || askedAt.current === version) return;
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
    if (entryId === null) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // True while no read is in flight or scheduled because the tab is hidden: becoming visible reads
    // at once. Only set when nothing else is pending, so a read can never start twice.
    let parked = false;
    let failures = 0;
    // The request whose decided, reconciling state was applied (`decided` below).
    let appliedFor: string | null = null;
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
      const nextState = next ? displayState(next, { fieldLabels: labelsRef.current }) : null;
      // A request that ended before its commit is final, and this reading stops: the view shows only the
      // newest request. The committed one behind it is read by itself (`site` below).
      const settled = next === null ? waitingFor === null : next !== undefined && answers(next, waitingFor) && isFinal(nextState!);
      // A publish (or a send again) is decided at its commit: the entry is published at its version
      // from then on, while the reading goes on until the site's proof (stage 6: a republish reads
      // „Engar óbirtar breytingar“ while on its way, and a first publish is no longer „Aldrei birt“).
      // Whether the site shows it is the request's own state, never this. So is a withdrawal: the draft
      // is no longer published from its commit (the action is „Birta“), while the site's line keeps
      // what was published, with its mark, until the removal is confirmed. Once per request.
      const decided = next != null && answers(next, waitingFor) && next.status === 'committed' && next.request_id !== appliedFor;
      // The version a settled committed publish made the published one. The worker publishes
      // exactly the version a request carried (§6.2), so for this page's own request that is the
      // version it sent. Any other (one on its way when the page was opened, or one the view shows
      // in place of this page's) is read again: the version the page was rendered with may be
      // older, and a "Birt á vef ✓" over unpublished edits is the false success of §7.4.
      let settledVersion: number | null | undefined;
      if (decided && next && next.status === 'committed' && next.action !== 'unpublish') {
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
        if (next?.status === 'committed') setCommittedRow(next);
      }
      if (decided && next) {
        setPublished(next.action !== 'unpublish');
        if (next.action === 'unpublish') setPublishedVersion(null);
        else if (settledVersion !== undefined) setPublishedVersion(settledVersion);
        appliedFor = next.request_id;
      }
      if (settled && next !== undefined) return;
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

  // The autosave's hold on later edits while this page's publish request is decided.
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
    async (call: () => Promise<PublishActionResult>, sentVersion: number | null, release: (() => void) | null = null, action: RequestAction = 'publish'): Promise<boolean> => {
      // Truth first: from here what the site last showed may change, so it is no longer claimed.
      const known = siteRef.current;
      setCommittedRow(undefined);
      setBusy(true);
      setSending(action);
      setNotice(null);
      try {
        const result = await call();
        if ('ask' in result) {
          // The server asked instead of requesting (WR-17), so nothing changed, here or on the site:
          // what was known of the site is known still. The hold on later edits ends below, as after
          // any send that made no request, and the question is the editor's to answer.
          // A read that answered while the question was out knows more, and its row is kept.
          setCommittedRow((now) => (now === undefined ? known : now));
          questionId.current += 1;
          setQuestion({ id: questionId.current, version: result.version, placeholder: result.placeholder, copied: result.copied, returnFocus: askedFrom });
          return false;
        }
        if ('requestId' in result) {
          if ('copiedConfirmed' in result) copiedRef.current?.();
          releaseHold();
          releaseRef.current = release;
          release = null;
          sentVersionRef.current = sentVersion;
          requestedAtRef.current = Date.now();
          setAwaiting(result.requestId);
          setAwaitingAction(action);
          awaitingRef.current = result.requestId;
          setPollRun((n) => n + 1);
          return true;
        }
        setNotice(requestNotice(result.error));
        return false;
      } catch {
        setNotice(t.publish.requestFailed);
        return false;
      } finally {
        release?.(); // no request was made: nothing to hold edits for
        setBusy(false);
        setSending(null);
      }
    },
    [releaseHold],
  );
  /**
   * `confirmed`: the draft version whose question the editor answered with „Birta samt“. It goes with the
   * request as it is; the server skips its question only for that very version, so if a save since made
   * another, the editor is asked about that one.
   */
  const publishDraft = useCallback(async (confirmed?: number) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    // Without a confirmation the request is the very call it has always been.
    const request = (id: string, draftVersion: number) => (confirmed === undefined ? publish(id, draftVersion) : publish(id, draftVersion, confirmed));
    try {
      if (!prepare) {
        if (entryId !== null) await send(() => request(entryId, version), version);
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
      const { version: saved, entryId: savedId } = prepared;
      await send(() => request(savedId, saved), saved, prepared.release);
    } finally {
      sendingRef.current = false;
    }
  }, [prepare, send, publish, entryId, version]);
  const publishNow = useCallback(async (from?: HTMLElement) => {
    // Where the publish was asked from: a question that closes gives the focus back to it. The button
    // says which it is: Safari does not focus a button that is clicked, so the focus would not tell.
    askedFrom.current = from ?? (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setQuestion(null);
    await publishDraft();
  }, [publishDraft]);
  const confirmQuestion = useCallback(() => {
    const asked = question;
    if (asked === null) return;
    setQuestion(null);
    void publishDraft(asked.version);
  }, [question, publishDraft]);
  const dismissQuestion = useCallback((id: number) => setQuestion((asked) => (asked?.id === id ? null : asked)), []);

  const answering = row && answers(row, awaiting) ? row : null;
  // The newest request ended before its commit: the committed one behind it is what the site shows, so it
  // is read, unless it is known, and followed until its state is final (decision 111.4), on the same
  // schedule. The key makes an answer to an older question void: another request sent, or answered.
  const ended = loadSite !== undefined && sending === null && answering !== null && endedBeforeCommit(answering) ? answering.request_id : '';
  const { value: site } = usePolled<PublicationStatusRow | null | undefined>(async () => (entryId === null ? undefined : loadSite?.(entryId, tenantId)), {
    run: 0,
    initial: committedRow,
    pace: (known) => (ended !== '' && (known === undefined || (known !== null && !isFinal(displayState(known)))) ? 'soon' : false),
    key: ended,
  });
  siteRef.current = site;
  // The worker has decided this page's request (committed or not): later edits may be saved again.
  const decided = answering !== null && answering.status !== 'pending' && answering.status !== 'validating';
  useEffect(() => {
    if (decided) releaseHold();
  }, [decided, releaseHold]);
  // This page's own publish ended before its commit: its reason is counted, once per request (SV-10).
  const refusal = answering !== null && answering.request_id === awaiting ? publishRefusalOf(answering) : null;
  useEffect(() => {
    if (refusal !== null) reportPublishRefused(refusal);
  }, [awaiting, refusal]);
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
  // Being sent, or not yet committed: the only time the publishing controls' action waits (stage 6).
  // A committed request on its way to the site, retried or given up on, holds it back no more.
  const publishing =
    busy || (requestState !== null && requestState.tone === 'pending' && (answering === null || answering.status === 'pending' || answering.status === 'validating'));
  // The draft has saved changes since the published version (probe §14, 11), unless the database found
  // its content to be the published content again (an edit undone).
  const changed = publishedVersion !== null && version !== publishedVersion && sameAsPublishedAt !== version;
  // Said in place of „Birt á vef“ alone: any other state has more to say.
  const state: DisplayState | null =
    requestState?.tone === 'ok' && changed
      ? { label: t.publish.changed, tone: 'warning', detail: t.publish.changedDetail }
      : requestState;
  const redelivering = publishing && (busy ? sending === 'redeliver' : answering !== null ? answering.action === 'redeliver' : awaitingAction === 'redeliver');
  const onSite = published || inFlight;
  useEffect(() => {
    onSiteChange?.(onSite);
  }, [onSite, onSiteChange]);

  const track = state ? TRACKS[state.label] : undefined;
  const label = state?.label ?? (loaded ? t.publish.none : t.publish.loading);
  // "Birt á vef" has a check in the dot's place. It draws only when this page saw the state become
  // live during this visit, never on load: the label it showed first is remembered, and each new one.
  const shownLabel = state?.label ?? null;
  const [seen, setSeen] = useState<{ label: string | null; draw: boolean }>({ label: shownLabel, draw: false });
  if (shownLabel !== null && shownLabel !== seen.label) {
    setSeen({ label: shownLabel, draw: shownLabel === t.publish.live && seen.label !== null });
  }
  const check = shownLabel === t.publish.live ? (seen.draw ? 'draw' : 'still') : undefined;
  const readAgain = useCallback(() => {
    // Whatever request the view has now is the one to show, not only this page's own last one.
    awaitingRef.current = null;
    setAwaiting(null);
    setAwaitingAction(null);
    setPollRun((n) => n + 1);
  }, []);
  const unpublishNow = useCallback(async () => {
    if (entryId !== null) await send(() => unpublish(entryId), null, null, 'unpublish');
  }, [send, unpublish, entryId]);
  // A send again names the published version this page knows; the worker re-reads it when it settles
  // (no version is sent with it, so `settledVersion` is read again).
  // A refusal (another version published, a request on its way, the switch taken back) means what this
  // page knows is old: the published version is read again and so is the status.
  const redeliverNow = useCallback(async () => {
    if (sendingRef.current || entryId === null || publishedVersion === null) return;
    sendingRef.current = true;
    try {
      const sent = await send(() => redeliver(entryId, publishedVersion), null, null, 'redeliver');
      if (!sent && mountedRef.current) {
        try {
          setPublishedVersion(await loadPublishedVersionRef.current(entryId));
        } catch {
          // Unread: the next refusal reads it again.
        }
        setPollRun((n) => n + 1);
      }
    } finally {
      sendingRef.current = false;
    }
  }, [send, redeliver, entryId, publishedVersion]);
  return {
    state,
    request: requestState,
    label,
    track,
    check,
    answering,
    titles,
    loadFailed,
    notice,
    published,
    changed,
    inFlight,
    publishing,
    redelivering,
    publishedVersion,
    loaded,
    siteRow: site ?? null,
    publishNow,
    question,
    confirmQuestion,
    dismissQuestion,
    unpublishNow,
    redeliverNow,
    readAgain,
  };
}

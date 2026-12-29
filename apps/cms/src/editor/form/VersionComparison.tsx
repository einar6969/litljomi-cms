'use client';

import Link from 'next/link';
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { compareRevisionAction, restoreRevisionAction, type CompareRevisionResult, type RestoreRevisionResult } from '@/app/(editor)/t/[tenant]/actions';
import { t } from '@/i18n/is';
import { Button, linkButtonClasses } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import type { HistoryItem, HistoryPage } from '../history';
import { siteTime, versionTime } from '../publish/controls';
import { TAKEN_PARAM } from '../replaced';
import { RESTORED_PARAM } from '../revisions';
import { ComparedField, LostField, type FieldFetch } from './ComparedField';
import type { FieldDescriptor } from './descriptors';
import { differencesOf, fetchable, lostWarning, missingLines } from './version-differences';
import type { Compared } from './version-refs';

const h = t.editor.history;

export type VersionComparisonProps = {
  tenantSlug: string;
  entryId: string;
  /** The version opened: a publication, never a withdrawal. */
  version: HistoryItem & { revision_id: string };
  /** The later publications of the very same content, folded into this version: their versions' ids. */
  repeats?: readonly (string | null)[];
  /** The form's own fields, for their labels, kinds and options. */
  fields: readonly FieldDescriptor[];
  /** What the newest published version is on the site: proven, not proven, or the entry is withdrawn. */
  site: 'proven' | 'unproven' | 'withdrawn';
  /**
   * The version `site` speaks of. The comparison is read later than the history: when the newest version is
   * another one by then (someone published), `proven` is not said of it.
   */
  siteRevision?: string | null;
  /** Who last saved the draft, when they may be named (never the reader). */
  savedBy: string | null;
  /** The draft as the history read it with `savedBy`: they are named only while the draft is still that one. */
  draft?: Pick<NonNullable<HistoryPage['draft']>, 'version' | 'saved_at'> | null;
  /** Saves pending edits; false when they could not be saved. */
  settle: () => Promise<boolean>;
  /** An edit is typed or being saved now. */
  unsaved: boolean;
  /** The form can't save on top of what it has (a conflict, a lost session). */
  blocked: boolean;
  /** A publication of the entry is before its commit: restoring waits. */
  publishing: boolean;
  onBusyChange?: (busy: boolean) => void;
  /** After a restore; the default reopens the page with RESTORED_PARAM set to the version's id. */
  onRestored?: (revisionId: string) => void;
  /**
   * TM-13: puts one field of the version into the open form, as an edit of that field (`useFieldSets`),
   * with the line that stands beside it there. Without it no field is offered alone.
   */
  onFetchField?: (key: string, value: unknown, line: string) => void;
};

/** What was read: the comparison, or why there is none. */
type Read = Extract<CompareRevisionResult, { ok: true }> | { ok: false; code: 'cannot' | 'auth' | 'error' };

type Restore = 'idle' | 'restoring' | 'done' | 'conflict' | 'auth' | 'error';

/** Opens the entry page again, so the form shows the restored draft, and says which version it is. */
function reopenRestored(revisionId: string) {
  const url = new URL(window.location.href);
  url.searchParams.set(RESTORED_PARAM, revisionId);
  url.searchParams.delete(TAKEN_PARAM);
  window.location.assign(url.toString());
}

/**
 * A published version beside what is on the site, and the restore that starts from it (decision 111.2):
 * first what the restore would take from the draft, then the fields that differ, and at the foot the one
 * button with what it waits for. Everything under the panel's head.
 *
 * Pending edits are saved before the comparison is read, and it is read again when they change while it is
 * open and once a publication on its way has been committed. The restore sends back the draft version and
 * the schema version the comparison was made at: if either has changed, nothing is written, and „Hlaða
 * aftur“ reads the comparison again.
 */
export function VersionComparison(props: VersionComparisonProps) {
  const { tenantSlug, entryId, version, repeats = [], fields, site, siteRevision, savedBy, draft, settle, unsaved, blocked, publishing, onBusyChange, onRestored = reopenRestored, onFetchField } = props;
  const revisionId = version.revision_id;
  const [read, setRead] = useState<Read | null>(null);
  const [reading, setReading] = useState(true);
  const [unsettled, setUnsettled] = useState(false);
  const [restore, setRestore] = useState<Restore>('idle');
  // TM-13: the fields put into the form from this version while it is open, and what was last said of it.
  const [fetched, setFetched] = useState<ReadonlySet<string>>(() => new Set());
  const [fetchedSaid, setFetchedSaid] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const newest = useRef(0);

  /** Reads the comparison, once what is typed is saved. Null when a later read has taken over. */
  const load = async (): Promise<Read | null> => {
    const mine = ++newest.current;
    setReading(true);
    setUnsettled(false);
    const saved = await settle().catch(() => false);
    if (mine !== newest.current) return null;
    const result: CompareRevisionResult = await compareRevisionAction(entryId, revisionId).catch(() => ({ ok: false, code: 'error' }));
    if (mine !== newest.current) return null;
    const next: Read = result.ok || result.code !== 'invalid' ? (result as Read) : { ok: false, code: 'error' };
    setRead(next);
    setUnsettled(!saved);
    setReading(false);
    return next;
  };
  const loadNow = useEffectEvent(() => void load());
  useEffect(() => loadNow(), [entryId, revisionId, unsaved, publishing]);
  useEffect(() => () => void (newest.current += 1), []);

  const busy = restore === 'restoring' || restore === 'done';
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  // Signed in again, in the tab „Skrá inn“ opened: the comparison is read on the way back.
  const signedOut = restore === 'auth' || (read !== null && !read.ok && read.code === 'auth');
  const onReturn = useEffectEvent(() => {
    setRestore('idle');
    void load();
  });
  useEffect(() => {
    if (!signedOut) return;
    const back = () => onReturn();
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [signedOut]);

  // An answer that took the button away with the focus on it gives the focus to what stands there now.
  useEffect(() => {
    if (restore !== 'idle' && restore !== 'restoring' && document.activeElement === document.body) root.current?.querySelector<HTMLElement>('[data-act]')?.focus();
  }, [restore]);

  /** Reads all of it again, from nothing: what is shown is known to be old, or there is none. */
  const again = () => {
    setRestore('idle');
    setRead(null);
    root.current?.focus();
    void load();
  };

  const run = async (compared: Compared) => {
    setRestore('restoring');
    const result: RestoreRevisionResult = await restoreRevisionAction(entryId, revisionId, compared.draftVersion, compared.schemaVersion).catch(() => ({ ok: false, code: 'error' }));
    if (result.ok) return finish();
    switch (result.code) {
      case 'version_conflict':
        return setRestore('conflict');
      case 'auth':
        return setRestore('auth');
      case 'upcast_failed':
      case 'invalid':
        setRestore('idle');
        setRead({ ok: false, code: 'cannot' });
        return root.current?.focus();
      default:
        return setRestore('error');
    }
  };
  const finish = () => {
    setRestore('done');
    onRestored(revisionId);
  };

  /**
   * After an answer that never came the restore may have been made, so the draft is read before anything
   * is sent again: unchanged, it is restored; already this version, it was; anything else is shown.
   */
  const retry = async (shown: Compared) => {
    setRestore('restoring');
    const now = await load();
    if (now?.ok && now.draftVersion === shown.draftVersion && now.schemaVersion === shown.schemaVersion && now.newest.revisionId === shown.newest.revisionId) return run(now);
    if (now?.ok && now.draftVersion > shown.draftVersion && differencesOf(fields, now, false).draftIsVersion) return finish();
    setRestore('idle');
  };

  const differences = useMemo(() => (read?.ok ? differencesOf(fields, read, site === 'withdrawn') : null), [fields, read, site]);

  let body: ReactNode;
  if (read === null) body = <Loading />;
  else if (!read.ok) body = <Unread code={read.code} again={again} />;
  else {
    const d = differences!;
    const againstNewest = d.against === 'newest';
    const proven = againstNewest && site === 'proven' && (siteRevision == null || siteRevision === read.newest.revisionId);
    const other = !againstNewest ? h.inDraft : proven ? h.onSite : h.inNewest;
    const otherData = againstNewest ? read.newest.data : read.draft;
    // The newest version beside itself says nothing, nor beside a repeat of it.
    const itself = againstNewest && (read.newest.revisionId === revisionId || repeats.includes(read.newest.revisionId));
    const saver = savedBy !== null && draft && draft.version === read.draftVersion ? h.lastSaved.replace('{name}', savedBy).replace('{when}', siteTime(draft.saved_at, new Date())) : null;
    const waiting: Waiting = unsettled || blocked ? 'unsaved' : unsaved ? 'saving' : publishing ? 'publishing' : reading ? 'reading' : null;
    /**
     * TM-13: „Sækja bara þennan reit“ for a field whose value in this version differs from the draft's:
     * what the editor would change. The value is the version's own, brought to the current schema and
     * validated as a restore's is (`read.version`), so it does not go stale; what is compared with is the
     * draft as this comparison read it, so nothing is offered while edits are being saved or it is read
     * again. A field that refers to something deleted is not offered: the draft could not save it.
     */
    const fetchOf = (field: FieldDescriptor): FieldFetch | null => {
      if (!onFetchField) return null;
      if (fetched.has(field.key)) return { state: 'done' };
      const can = fetchable(field, read);
      if (can === 'same') return null;
      if (can === 'gone') return { state: 'gone' };
      if (restore !== 'idle' || (waiting !== null && waiting !== 'publishing')) return { state: 'off' };
      return {
        state: 'ready',
        run: () => {
          onFetchField(field.key, read.version[field.key], h.fetchedLine.replace('{when}', versionTime(version.at, new Date())));
          setFetched((was) => new Set(was).add(field.key));
          setFetchedSaid(`${h.fetched}: ${field.label}`);
        },
      };
    };
    // Each field once: with the comparison where it is shown there, else with what a restore would take.
    const compared = itself ? [] : d.changed;
    body = (
      <>
        {d.lost.length > 0 ? (
          <section className="vc-lost" data-testid="version-lost">
            <h3>
              <Icon name="warning" />
              {h.lost}
            </h3>
            <p>{h.lostDetail}</p>
            {saver ? <p>{saver}</p> : null}
            <dl>
              {d.lost.map((field) => (
                <LostField key={field.key} field={field} compared={read} fetch={compared.includes(field) ? null : fetchOf(field)} />
              ))}
            </dl>
          </section>
        ) : null}
        {itself ? null : (
          <>
            {d.lost.length > 0 && proven ? <h3 className="vc-against">{h.againstSite}</h3> : null}
            {d.changed.map((field) => (
              <ComparedField key={field.key} field={field} a={read.version[field.key]} b={otherData[field.key]} other={other} onSite={proven} compared={read} fetch={fetchOf(field)} />
            ))}
            {d.same.length > 0 ? <p className="vc-same">{h.sameInBoth.replace('{fields}', d.same.map((f) => f.label).join(', '))}</p> : null}
          </>
        )}
        <Foot
          tenantSlug={tenantSlug}
          compared={read}
          lost={d.lost.length}
          nothing={d.draftIsVersion ? (itself ? h.sameAsDraft : h.nothingToRestore) : null}
          restore={restore}
          waiting={waiting}
          again={again}
          run={() => void run(read)}
          retry={() => void retry(read)}
        />
      </>
    );
  }
  return (
    <div ref={root} tabIndex={-1} className="vc" aria-busy={reading} data-testid="version-comparison">
      {body}
      {/* Not role="status": the form's save status is the page's one status region. */}
      <p aria-live="polite" className="sr-only" data-testid="field-fetched">
        {fetchedSaid}
      </p>
    </div>
  );
}

export function Loading() {
  return (
    <div className="vc-loading">
      <p role="status" className="help">
        {h.loading}
      </p>
      <span aria-hidden="true" />
      <span aria-hidden="true" />
      <span aria-hidden="true" />
    </div>
  );
}

/** No comparison, and so no restore: why, and what can be done about it. */
export function Unread({ code, again }: { code: 'cannot' | 'auth' | 'error'; again: () => void }) {
  if (code === 'cannot') return <Notice role="alert">{h.cannot}</Notice>;
  return (
    <div className="vc-stack">
      <Notice tone="error" role="alert">
        {code === 'auth' ? t.editor.signedOut : h.loadFailed}
      </Notice>
      {code === 'auth' ? <SignIn /> : <Act onClick={again}>{h.retry}</Act>}
    </div>
  );
}

export const SignIn = () => (
  <a href="/login" target="_blank" rel="noreferrer" className={linkButtonClasses('ink')} data-act="">
    {t.editor.signIn}
  </a>
);

/** The foot's one button. Off, it keeps the focus and does nothing. */
export function Act({ off = false, describedBy, onClick, children }: { off?: boolean; describedBy?: string; onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ink" data-act="" aria-disabled={off || undefined} aria-describedby={describedBy} onClick={off ? undefined : onClick}>
      {children}
    </Button>
  );
}

/** What the button waits for: edits that couldn't be saved, their saving, a publication's commit, or the comparison being read again. */
type Waiting = 'unsaved' | 'saving' | 'publishing' | 'reading' | null;

type FootProps = {
  tenantSlug: string;
  compared: Compared;
  lost: number;
  /** The draft is the version already: this line, and no button. */
  nothing: string | null;
  restore: Restore;
  waiting: Waiting;
  again: () => void;
  run: () => void;
  retry: () => void;
};

/** What to know before restoring, the button, and what it leaves alone; or how the restore ended. Always in view. */
function Foot({ tenantSlug, compared, lost, nothing, restore, waiting, again, run, retry }: FootProps) {
  const noteId = useId();
  const label = (
    <>
      <Icon name="restore" />
      {lost > 0 ? h.replace : h.restore}
    </>
  );
  const under = (text: string) => (
    <p id={noteId} className="help vc-under">
      {text}
    </p>
  );
  let content: ReactNode;
  if (restore === 'conflict')
    content = (
      <>
        <Notice tone="error" role="alert">
          {h.conflict}
        </Notice>
        <Act describedBy={noteId} onClick={again}>
          {h.conflictReload}
        </Act>
        {under(h.conflictDetail)}
      </>
    );
  else if (restore === 'auth')
    content = (
      <>
        <Notice tone="error" role="alert">
          {h.signedOut}
        </Notice>
        <SignIn />
      </>
    );
  else if (restore === 'error')
    content = (
      <>
        <Notice tone="error" role="alert">
          {h.failed}
        </Notice>
        <Act describedBy={noteId} onClick={retry}>
          {h.retry}
        </Act>
        {under(h.failedDetail)}
      </>
    );
  else if (waiting === 'unsaved' && restore === 'idle')
    // What waits in the form isn't in the comparison, so nothing is offered on top of it.
    content = (
      <>
        <Notice tone="error" role="alert">
          {t.editor.error}
        </Notice>
        <Act onClick={again}>{h.retry}</Act>
      </>
    );
  else if (nothing !== null && waiting !== 'saving' && restore === 'idle') return <p className="vc-same">{nothing}</p>;
  else
    content = (
      <>
        <Before tenantSlug={tenantSlug} compared={compared} lost={lost} />
        <Act off={waiting !== null || restore !== 'idle'} describedBy={noteId} onClick={run}>
          {restore !== 'idle' ? h.restoring : waiting === 'saving' ? h.saving : label}
        </Act>
        {under(restore === 'idle' && waiting === 'saving' ? h.savingDetail : restore === 'idle' && waiting === 'publishing' ? h.publishing : h.siteUnchanged)}
      </>
    );
  return <div className="vc-stack vc-foot">{content}</div>;
}

export function Before({ tenantSlug, compared, lost }: { tenantSlug: string; compared: Pick<Compared, 'dropsFields' | 'version' | 'files' | 'entries'>; lost: number }) {
  const missing = useMemo(() => missingLines(compared, new Date()), [compared]);
  return (
    <>
      {compared.dropsFields ? <Notice>{h.olderSchema}</Notice> : null}
      {missing.trashed ? (
        <Notice icon="trash">
          {missing.trashed}{' '}
          <Link href={`/t/${encodeURIComponent(tenantSlug)}/trash`} prefetch={false}>
            {h.openTrash}
          </Link>
        </Notice>
      ) : null}
      {missing.gone ? <Notice>{missing.gone}</Notice> : null}
      {lost > 0 ? <Notice tone="warning">{lostWarning(lost)}</Notice> : null}
    </>
  );
}

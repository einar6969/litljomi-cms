'use client';

import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { compareReplacedAction, takeBackDraftAction, type CompareReplacedResult, type TakeBackDraftResult } from '@/app/(editor)/t/[tenant]/actions';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { TAKEN_PARAM, type ReplacedDraft } from '../replaced';
import { RESTORED_PARAM } from '../revisions';
import { ComparedField } from './ComparedField';
import type { FieldDescriptor } from './descriptors';
import { Act, Before, Loading, SignIn, Unread } from './VersionComparison';
import { differs, type ComparedWithDraft } from './version-refs';

const h = t.editor.history;
const r = h.replaced;

export type ReplacedComparisonProps = {
  tenantSlug: string;
  entryId: string;
  copy: ReplacedDraft;
  /** The form's own fields, for their labels, kinds and options. */
  fields: readonly FieldDescriptor[];
  /** As for a version's comparison (`VersionComparisonProps`). */
  settle: () => Promise<boolean>;
  unsaved: boolean;
  blocked: boolean;
  publishing: boolean;
  onBusyChange?: (busy: boolean) => void;
  /** After it was taken back; the default reopens the page with TAKEN_PARAM set to the copy's id. */
  onTaken?: (replacedId: string) => void;
};

type Read = Extract<CompareReplacedResult, { ok: true }> | { ok: false; code: 'gone' | 'cannot' | 'auth' | 'error' };
type Take = 'idle' | 'taking' | 'done' | 'conflict' | 'auth' | 'error';

/** Opens the entry page again, so the form shows the draft that was taken back, and says which one it is. */
function reopenTaken(replacedId: string) {
  const url = new URL(window.location.href);
  url.searchParams.set(TAKEN_PARAM, replacedId);
  url.searchParams.delete(RESTORED_PARAM);
  window.location.assign(url.toString());
}

/**
 * A replaced draft beside the draft as it is now, and the way back to it (spec §5.5). It goes by the rules of
 * a version's comparison (`VersionComparison`), whose parts it uses: pending edits are saved before it is
 * read, it is read again when they change while it is open, and taking the copy back sends the draft
 * version and the schema version it was made at, so a draft that changed meanwhile is never replaced
 * unseen. What differs is shown whole: both sides are the entry's own drafts, and nothing here speaks of
 * the site.
 */
export function ReplacedComparison({ tenantSlug, entryId, copy, fields, settle, unsaved, blocked, publishing, onBusyChange, onTaken = reopenTaken }: ReplacedComparisonProps) {
  const [read, setRead] = useState<Read | null>(null);
  const [reading, setReading] = useState(true);
  const [unsettled, setUnsettled] = useState(false);
  const [take, setTake] = useState<Take>('idle');
  const root = useRef<HTMLDivElement>(null);
  const newest = useRef(0);
  const noteId = useId();

  /** Reads the comparison, once what is typed is saved. Null when a later read has taken over. */
  const load = async (): Promise<Read | null> => {
    const mine = ++newest.current;
    setReading(true);
    setUnsettled(false);
    const saved = await settle().catch(() => false);
    if (mine !== newest.current) return null;
    const result: CompareReplacedResult = await compareReplacedAction(entryId, copy.id).catch(() => ({ ok: false, code: 'error' }));
    if (mine !== newest.current) return null;
    const next: Read = result.ok || result.code !== 'invalid' ? (result as Read) : { ok: false, code: 'error' };
    setRead(next);
    setUnsettled(!saved);
    setReading(false);
    return next;
  };
  const loadNow = useEffectEvent(() => void load());
  useEffect(() => loadNow(), [entryId, copy.id, unsaved, publishing]);
  useEffect(() => () => void (newest.current += 1), []);

  const busy = take === 'taking' || take === 'done';
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  // Signed in again, in the tab „Skrá inn“ opened: the comparison is read on the way back.
  const signedOut = take === 'auth' || (read !== null && !read.ok && read.code === 'auth');
  const onReturn = useEffectEvent(() => {
    setTake('idle');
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
    if (take !== 'idle' && take !== 'taking' && document.activeElement === document.body) root.current?.querySelector<HTMLElement>('[data-act]')?.focus();
  }, [take]);

  const again = () => {
    setTake('idle');
    setRead(null);
    root.current?.focus();
    void load();
  };
  const finish = () => {
    setTake('done');
    onTaken(copy.id);
  };
  const run = async (compared: ComparedWithDraft) => {
    setTake('taking');
    const result: TakeBackDraftResult = await takeBackDraftAction(entryId, copy.id, compared.draftVersion, compared.schemaVersion).catch(() => ({ ok: false, code: 'error' }));
    if (result.ok) return finish();
    switch (result.code) {
      case 'version_conflict':
        return setTake('conflict');
      case 'auth':
        return setTake('auth');
      case 'gone':
      case 'cannot':
        setTake('idle');
        setRead({ ok: false, code: result.code });
        return root.current?.focus();
      default:
        return setTake('error');
    }
  };
  const isSame = (compared: ComparedWithDraft) => !fields.some((f) => differs(compared.version[f.key], compared.draft[f.key]));
  /**
   * After an answer that never came it may have been made, so the draft is read before anything is sent
   * again: unchanged, it is taken back; already this copy, it was; anything else is shown.
   */
  const retry = async (shown: ComparedWithDraft) => {
    setTake('taking');
    const now = await load();
    if (now?.ok && now.draftVersion === shown.draftVersion && now.schemaVersion === shown.schemaVersion) return run(now);
    if (now?.ok && now.draftVersion > shown.draftVersion && isSame(now)) return finish();
    setTake('idle');
  };

  const changed = useMemo(() => (read?.ok ? fields.filter((f) => differs(read.version[f.key], read.draft[f.key])) : []), [fields, read]);
  const under = (text: string) => (
    <p id={noteId} className="help vc-under">
      {text}
    </p>
  );
  const refused = (text: string) => (
    <Notice tone="error" role="alert">
      {text}
    </Notice>
  );

  let body: ReactNode;
  if (read === null) body = <Loading />;
  else if (!read.ok) body = read.code === 'gone' ? <Notice role="alert">{r.gone}</Notice> : <Unread code={read.code} again={again} />;
  else {
    const waiting = unsettled || blocked ? 'unsaved' : unsaved ? 'saving' : publishing ? 'publishing' : reading ? 'reading' : null;
    let foot: ReactNode;
    if (take === 'conflict')
      foot = (
        <>
          {refused(h.conflict)}
          <Act describedBy={noteId} onClick={again}>
            {h.conflictReload}
          </Act>
          {under(h.conflictDetail)}
        </>
      );
    else if (take === 'auth')
      foot = (
        <>
          {refused(h.signedOut)}
          <SignIn />
        </>
      );
    else if (take === 'error')
      foot = (
        <>
          {refused(r.failed)}
          <Act describedBy={noteId} onClick={() => void retry(read)}>
            {h.retry}
          </Act>
          {under(h.failedDetail)}
        </>
      );
    else if (waiting === 'unsaved' && take === 'idle')
      // What waits in the form isn't in the comparison, so nothing is offered on top of it.
      foot = (
        <>
          {refused(t.editor.error)}
          <Act onClick={again}>{h.retry}</Act>
        </>
      );
    else if (changed.length === 0 && waiting !== 'saving' && take === 'idle') foot = null;
    else
      foot = (
        <>
          <Before tenantSlug={tenantSlug} compared={read} lost={0} />
          <Act off={waiting !== null || take !== 'idle'} describedBy={noteId} onClick={() => void run(read)}>
            {take !== 'idle' ? (
              r.taking
            ) : waiting === 'saving' ? (
              h.saving
            ) : (
              <>
                <Icon name="restore" />
                {r.take}
              </>
            )}
          </Act>
          {under(take === 'idle' && waiting === 'saving' ? h.savingDetail : take === 'idle' && waiting === 'publishing' ? h.publishing : r.safe)}
        </>
      );
    const same = fields.filter((f) => !changed.includes(f));
    body = (
      <>
        {changed.map((field) => (
          <ComparedField key={field.key} field={field} a={read.version[field.key]} b={read.draft[field.key]} other={h.inDraft} onSite={false} compared={read} />
        ))}
        {changed.length > 0 && same.length > 0 ? <p className="vc-same">{h.sameInBoth.replace('{fields}', same.map((f) => f.label).join(', '))}</p> : null}
        {foot === null ? <p className="vc-same">{r.same}</p> : <div className="vc-stack vc-foot">{foot}</div>}
      </>
    );
  }
  return (
    <div ref={root} tabIndex={-1} className="vc" aria-busy={reading} data-testid="replaced-comparison">
      {body}
    </div>
  );
}

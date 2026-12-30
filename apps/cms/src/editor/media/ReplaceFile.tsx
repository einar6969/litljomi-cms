'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { replaceFileAction, replacePlanAction } from '@/app/(editor)/t/[tenant]/replace-actions';
import { t } from '@/i18n/is';
import { Button, linkButtonClasses } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import { counted } from '../overview';
import { PublishSeveral } from '../publish/PublishSeveral';
import { fileMeta } from './library-format';
import { REPLACE_AT_ONCE, type Replaced, type ReplaceFailure, type ReplaceFileCard, type ReplacePlan } from './replace';

type Props = {
  tenantId: string;
  tenantSlug: string;
  /** The file whose place is taken, and the one that takes it. */
  from: string;
  to: string;
  /** Called once the dialog has closed; `changed`: an entry has the new file, or may have. */
  onClosed: (changed: boolean) => void;
  returnFocus?: RefObject<HTMLElement | null>;
};

/** `unknown`: no answer came for these, so they may have the new file and may not. */
type Said = Replaced & { unknown: string[] };

const REASONS: Record<ReplaceFailure['reason'], string> = { outdated: t.library.replace.outdated, locked: t.library.replace.locked, conflict: t.library.replace.conflict, auth: t.editor.signedOut, error: t.library.replace.failed };
/** Said of an entry whose answer was lost, as where several are published. */
const LOST = t.publish.several.unknown;

/**
 * „Skipta um skrá“ (MD-02): one file in another's place, in every entry whose draft uses it. It shows the
 * two files and the entries before anything is changed. What it changes is drafts: the site changes when the
 * editor publishes, which the same dialog then offers for the entries that hold nothing else unpublished
 * (`PublishSeveral`). An entry that could not be changed is named, with why, and the others go on.
 */
export function ReplaceFile({ tenantId, tenantSlug, from, to, onClosed, returnFocus }: Props) {
  const r = t.library.replace;
  const [plan, setPlan] = useState<ReplacePlan | 'auth' | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [replaced, setReplaced] = useState<Said | null>(null);
  const result = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    setPlan(null);
    replacePlanAction(tenantSlug, from, to).then(
      (answer) => live && setPlan(answer.ok ? answer.plan : answer.code === 'auth' ? 'auth' : 'failed'),
      () => live && setPlan('failed'),
    );
    return () => {
      live = false;
    };
  }, [tenantSlug, from, to, attempt]);

  useEffect(() => {
    if (replaced !== null) result.current?.focus();
  }, [replaced]);

  const run = async (uses: ReplacePlan['uses'], lock: (locked: boolean) => void) => {
    setBusy(true);
    lock(true);
    const all: Said = { done: [], failed: [], unknown: [] };
    for (let i = 0; i < uses.length; i += REPLACE_AT_ONCE) {
      const ids = uses.slice(i, i + REPLACE_AT_ONCE).map((u) => u.entryId);
      const answer = await replaceFileAction(tenantSlug, from, to, ids).catch(() => null);
      if (answer?.ok) {
        all.done.push(...answer.replaced.done);
        all.failed.push(...answer.replaced.failed);
      } else if (answer === null || answer.code === 'error') all.unknown.push(...ids);
      else {
        const reason = answer.code === 'auth' ? 'auth' : 'error';
        all.failed.push(...ids.map((entryId) => ({ entryId, reason }) as const));
      }
    }
    lock(false);
    setBusy(false);
    setReplaced(all);
  };

  const body = (close: () => void, lock: (locked: boolean) => void) => {
    if (plan === null) return <p className="help">{t.editor.reference.loading}</p>;
    if (plan === 'auth' || plan === 'failed')
      return (
        <Notice as="div" tone="error" role="alert">
          {plan === 'auth' ? t.editor.signedOut : r.loadFailed}
          <div className="note-acts">
            {plan === 'auth' ? (
              <a href="/login" target="_blank" rel="noreferrer">
                {t.editor.signIn}
              </a>
            ) : null}
            <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
              {t.editor.retry}
            </Button>
          </div>
        </Notice>
      );
    if (replaced !== null) {
      const { done, failed, unknown } = replaced;
      const listed = (id: string, why?: string) => {
        const use = plan.uses.find((u) => u.entryId === id);
        return use ? (
          <li key={id}>
            <span className="sev-t">
              <b>{use.title ?? t.entries.untitled}</b>
              {why ? <span className="err">{why}</span> : null}
            </span>
            <Link href={use.href} className={linkButtonClasses('secondary', 'sm')} aria-label={`${t.publish.several.open}: ${use.title ?? t.entries.untitled}`}>
              {t.publish.several.open}
            </Link>
          </li>
        ) : null;
      };
      const said = done.length > 0 ? counted(done.length, r.done) : unknown.length > 0 ? LOST : failed.length > 0 ? r.none : r.unused;
      const thumb = plan.to.thumbUrl;
      return (
        <>
          <h3 ref={result} tabIndex={-1} data-testid="replace-result">
            {said}
          </h3>
          {unknown.length > 0 ? (
            <section className="card sev" data-testid="replace-unknown">
              <ul className="sev-list">{unknown.map((id) => listed(id, said === LOST ? undefined : LOST))}</ul>
            </section>
          ) : null}
          {failed.length > 0 ? (
            <section className="card sev" data-testid="replace-failed">
              <h2>{r.kept}</h2>
              <ul className="sev-list">{failed.map(({ entryId, reason }) => listed(entryId, REASONS[reason]))}</ul>
            </section>
          ) : null}
          {done.length > 0 ? (
            <PublishSeveral tenantId={tenantId} entries={done} readyBody={r.readyBody} thumbs={thumb ? Object.fromEntries(done.map((e) => [e.id, thumb])) : {}} />
          ) : null}
          <div className="dlg-acts">
            <Button onClick={close}>{r.close}</Button>
          </div>
        </>
      );
    }
    return (
      <>
        <div className="rep-pair">
          <FileCard label={r.now} file={plan.from} />
          <Icon name="arrowRight" size={20} />
          <FileCard label={r.instead} file={plan.to} />
        </div>
        {plan.uses.length === 0 ? (
          <p>{r.unused}</p>
        ) : (
          <>
            <div>
              <h3>{counted(plan.uses.length, r.in)}</h3>
              <ul className="sev-list rep-uses" data-testid="replace-uses">
                {plan.uses.map((use) => (
                  <li key={use.entryId}>
                    {plan.from.thumbUrl ? <img src={plan.from.thumbUrl} alt="" /> : null}
                    <span className="sev-t">
                      <b className={use.title ? undefined : 'text-muted'}>{use.title ?? t.entries.untitled}</b>
                      {use.typeLabel ? <span className="help">{use.typeLabel}</span> : null}
                    </span>
                    <StatusBadge tone={use.state.tone}>{use.state.label}</StatusBadge>
                  </li>
                ))}
              </ul>
            </div>
            {plan.from.kind === 'image' ? <p className="help">{r.altsStay}</p> : null}
            <p className="help">{r.siteLater}</p>
          </>
        )}
        <div className="dlg-acts">
          <Button disabled={busy} onClick={close}>
            {plan.uses.length === 0 ? r.close : r.cancel}
          </Button>
          {plan.uses.length === 0 ? null : (
            <Button variant="ink" disabled={busy} onClick={() => void run(plan.uses, lock)}>
              {busy ? r.busy : r.confirm}
            </Button>
          )}
        </div>
      </>
    );
  };

  return (
    <Dialog title={r.title} className="dlg-replace" onClosed={() => onClosed(replaced !== null && replaced.done.length + replaced.unknown.length > 0)} returnFocus={returnFocus} testId="replace-file">
      {(close, lock) => <div className="rep">{body(close, lock)}</div>}
    </Dialog>
  );
}

function FileCard({ label, file }: { label: string; file: ReplaceFileCard }) {
  return (
    <figure>
      {file.thumbUrl ? (
        <img src={file.thumbUrl} alt="" />
      ) : (
        <span className="rep-doc">
          <Icon name={file.kind === 'image' ? 'image' : 'file'} size={20} />
        </span>
      )}
      <figcaption>
        <span className="help">{label}</span>
        <b>{file.filename}</b>
        <span className="help">{fileMeta(file)}</span>
      </figcaption>
    </figure>
  );
}

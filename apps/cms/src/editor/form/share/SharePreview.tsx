'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { QUESTION_MAX } from '@/lib/shared-preview';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { aheadTime } from '../../publish/schedule';
import { isBehind, isOutdated, type PreviewAnswer } from '../../shared-preview';
import { dayWords } from '../together/Notes';
import type { SharedPreview } from './use-shared-preview';

const s = t.sharedPreview;

/** How long „Hlekkur afritaður“ stands in the button after a copy. */
const COPIED_MS = 1600;

/**
 * What has been answered, the newest first: the name, the comment and when, as plain text. A name is what somebody
 * typed, and the list says so. `removed`: takes the focus as the button that was pressed goes.
 */
function Answers({ sharing, answers, removed }: { sharing: SharedPreview; answers: readonly PreviewAnswer[]; removed: () => void }) {
  const now = new Date();
  const remove = async (answer: PreviewAnswer) => {
    if (!sharing.busy && (await sharing.remove(answer))) removed();
  };
  return (
    <>
      <ul className="shp-list">
        {answers.map((answer) => (
          <li key={answer.id} className="shp-a" data-testid="preview-answer" data-verdict={answer.verdict}>
            <p className="shp-v">
              <Icon name={answer.verdict === 'ok' ? 'check' : 'warning'} />
              {answer.verdict === 'ok' ? s.ok : s.change}
            </p>
            {answer.comment ? <p className="memo-text">{answer.comment}</p> : null}
            <p className="memo-by" suppressHydrationWarning>
              {answer.name}, {dayWords(answer.answered_on, now)}
            </p>
            {answer.question === sharing.shared.link?.question ? null : <p className="memo-by">{s.askedThen.replace('{question}', () => answer.question)}</p>}
            <p className="shp-foot">
              {isOutdated(answer, sharing.shared.link, sharing.version) ? <span className="shp-since">{s.changedSince}</span> : null}
              <button type="button" className="lnk" aria-label={s.removeNamed.replace('{name}', () => answer.name)} aria-disabled={sharing.busy || undefined} onClick={() => void remove(answer)}>
                {s.remove}
              </button>
            </p>
          </li>
        ))}
      </ul>
      <p className="memo-by">{s.names}</p>
    </>
  );
}

/**
 * The card on the entry: whether a link is open and until when, and the answers. There only once something has been
 * shared. `place`: in the column of the controls, or under the title where there is no column (notes.css).
 */
export function SharedCard({ sharing, place, onOpen }: { sharing: SharedPreview; place: 'column' | 'under'; onOpen: (from: HTMLElement) => void }) {
  const id = useId();
  const show = useRef<HTMLButtonElement>(null);
  const { link, answers } = sharing.shared;
  return (
    <section className="memos" data-place={place} aria-labelledby={id} data-testid="shared-card">
      <div className="memos-h">
        <h2 id={id}>{s.card}</h2>
        <button ref={show} type="button" className="memo-new" aria-haspopup="dialog" aria-label={`${s.show}: ${s.title}`} onClick={(e) => onOpen(e.currentTarget)}>
          {s.show}
        </button>
      </div>
      {sharing.read ? (
        <p className="shp-line" suppressHydrationWarning>
          {link ? s.open.replace('{when}', aheadTime(link.ends_at, new Date())) : s.shut}
          {link && answers.length === 0 ? ` ${s.none}` : null}
        </p>
      ) : (
        <p className="memo-unread" data-testid="shared-not-read">
          <Icon name="warning" />
          {s.notRead}
        </p>
      )}
      {link && isBehind(link, sharing.version) ? <p className="shp-line">{s.older}</p> : null}
      {answers.length > 0 ? <Answers sharing={sharing} answers={answers} removed={() => show.current?.focus()} /> : null}
      <Problem sharing={sharing} />
    </section>
  );
}

/** The address of a link just made: this once, to copy. The field is there for a clipboard that refuses. */
function Made({ address, close }: { address: string; close: () => void }) {
  const id = useId();
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  useEffect(() => {
    if (copied !== 'yes') return;
    const done = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(done);
  }, [copied]);
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(address);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };
  return (
    <>
      <p role="status">{s.made}</p>
      <Field label={s.address} htmlFor={id} error={copied === 'failed' ? s.copyFailed : undefined}>
        <input id={id} type="text" readOnly value={address} onFocus={(e) => e.currentTarget.select()} data-testid="shared-address" />
      </Field>
      <span className="sr-only" aria-live="polite">
        {copied === 'yes' ? s.copied : ''}
      </span>
      <div className="dlg-acts">
        <Button onClick={close}>{s.done}</Button>
        <Button ref={button} variant="ink" onClick={() => void copy()}>
          <Icon name={copied === 'yes' ? 'check' : 'copy'} />
          {copied === 'yes' ? s.copied : s.copy}
        </Button>
      </div>
    </>
  );
}

/** The question, and the link that asks it. */
function Ask({ sharing, blocked, cancel, act }: { sharing: SharedPreview; blocked: boolean; cancel: { label: string; run: () => void }; act: (work: () => Promise<boolean>) => Promise<boolean> }) {
  const id = useId();
  const [question, setQuestion] = useState<string>(sharing.shared.link?.question ?? s.questionDefault);
  const [empty, setEmpty] = useState(false);
  const make = async () => {
    if (sharing.busy) return;
    if (question.trim() === '') return setEmpty(true);
    await act(() => sharing.make(question.trim()));
  };
  return (
    <>
      <p>{s.intro}</p>
      <Field label={s.question} htmlFor={id} help={`${s.rules} ${sharing.shared.link ? s.endsThis : s.endsAny}`} error={empty ? s.errors.question : undefined}>
        <textarea
          id={id}
          rows={2}
          maxLength={QUESTION_MAX}
          value={question}
          readOnly={sharing.busy}
          data-autofocus="pointer"
          onChange={(e) => {
            setQuestion(e.target.value);
            setEmpty(false);
          }}
        />
      </Field>
      <Problem sharing={sharing} />
      <div className="dlg-acts">
        <Button onClick={cancel.run} disabled={sharing.busy}>
          {cancel.label}
        </Button>
        <Button variant="ink" disabled={blocked} aria-disabled={sharing.busy || undefined} aria-busy={sharing.busy || undefined} onClick={() => void make()}>
          {s.make}
        </Button>
      </div>
    </>
  );
}

const Problem = ({ sharing }: { sharing: SharedPreview }) =>
  sharing.problem ? (
    <Notice tone="error" role="alert">
      {sharing.problem}
    </Notice>
  ) : null;

/**
 * „Deila forskoðun“, in its dialog: the question and „Búa til hlekk“, the address once, and for a link that is open
 * until when, the way to show the newest draft in it and to end it. Nothing closes it while something is on its way:
 * the address of a link made meanwhile would be lost.
 */
export function SharePreviewQuestion({ sharing, blocked, close, lock }: { sharing: SharedPreview; blocked: boolean; close: () => void; lock: (locked: boolean) => void }) {
  const [another, setAnother] = useState(false);
  const inside = useRef<HTMLDivElement>(null);
  const { shared, busy, made } = sharing;
  const { link, answers } = shared;
  // What was pressed goes with the view it was in: the focus stays in the dialog. (A link just made takes it to „Afrita hlekk“.)
  const view = made ? 'made' : !link || another ? 'ask' : isBehind(link, sharing.version) ? 'older' : 'newest';
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    const at = document.activeElement;
    if (at === null || at.contains(inside.current)) inside.current?.focus();
  }, [view]);
  const act = async (work: () => Promise<boolean>) => {
    lock(true);
    const done = await work();
    lock(false);
    return done;
  };
  const run = (work: () => Promise<boolean>) => () => (busy ? undefined : void act(work));
  const list = answers.length > 0 ? (
    <section className="shp-answers">
      <h3>{s.answers}</h3>
      <Answers sharing={sharing} answers={answers} removed={() => inside.current?.focus()} />
    </section>
  ) : null;
  const body = made ? (
    <Made address={made} close={close} />
  ) : !link || another ? (
    <>
      <Ask sharing={sharing} blocked={blocked} act={act} cancel={another && link ? { label: s.back, run: () => setAnother(false) } : { label: t.publish.cancel, run: close }} />
      {another ? null : list}
    </>
  ) : (
    <>
      <p suppressHydrationWarning>{s.open.replace('{when}', aheadTime(link.ends_at, new Date()))}</p>
      <p>{s.asked.replace('{question}', () => link.question)}</p>
      {!isBehind(link, sharing.version) ? null : (
        <Notice as="div" tone="info" data-testid="shared-older">
          <p>{s.older}</p>
          <div className="note-acts">
            <Button size="sm" disabled={blocked} aria-disabled={busy || undefined} onClick={run(sharing.update)}>
              {s.update}
            </Button>
          </div>
        </Notice>
      )}
      {list ?? <p className="help">{s.none}</p>}
      <Problem sharing={sharing} />
      <p className="help">{s.lost}</p>
      <div className="dlg-acts">
        <Button disabled={blocked || busy} onClick={() => setAnother(true)}>
          {s.another}
        </Button>
        <Button variant="danger" aria-disabled={busy || undefined} onClick={run(sharing.close)}>
          {s.close}
        </Button>
      </div>
    </>
  );
  return (
    <div className="dlg-ask" aria-busy={busy || undefined} ref={inside} tabIndex={-1}>
      {sharing.read ? null : <Notice tone="warning">{s.notRead}</Notice>}
      <div aria-live="polite">{sharing.said ? <Notice tone="success">{sharing.said}</Notice> : null}</div>
      {body}
    </div>
  );
}

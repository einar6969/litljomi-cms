'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { altEntriesAction, altRoundAction, answerAltAction } from '@/app/(editor)/t/[tenant]/alt-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { fieldHelpId } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { LostText, useLostPaste } from '@/ui/LostText';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { StatusBadge } from '@/ui/StatusBadge';
import { PublishSeveral } from '../publish/PublishSeveral';
import type { SeveralEntry } from '../publish/several';
import { altLine, answeredCount, MAX_SKIPPED, reviewedHeading, ROUND_SIZE, stillWaitingLine, useId as keyOf, waitingLine, type AltItem, type AltRound, type UseKey } from './alt-round';
import { MAX_ALT_LENGTH } from './asset-metadata';
import type { AltAnswer } from './image-uses';

type Props = { tenantId: string; tenantSlug: string; libraryHref: string; initial: AltRound };

/** What was answered in one entry: how many texts, how many decorations, and a picture to know it by. */
type Answered = { texts: number; decorative: number; thumb: string | null };
type Problem = 'gone' | 'outdated' | 'locked' | 'failed' | 'auth' | 'loadFailed';

/** The entries of a session are read this many at a time (`altEntriesAction`'s limit). */
const ENTRIES_AT_ONCE = ROUND_SIZE * 2;

const leftKey = (use: AltItem) => `${keyOf(use)} ${use.assetId}`;

/**
 * The alt-text session (MD-01; decision 116.4): one image at a time, large, in the place it is used, with
 * one question. Ten make a round, so a large backlog is never faced whole; the round's end says how many
 * are done and how many wait, and offers the entries for publishing.
 *
 * Each answer is saved in the entry's draft before the next image comes: „Vista og næsta“ writes the
 * text, „Skrautmynd“ marks it as decoration, „Sleppa“ leaves it for later and saves nothing. Nothing is
 * published until the editor asks for it at the round's end.
 */
export function AltSession({ tenantId, tenantSlug, libraryHref, initial }: Props) {
  const s = t.library.alts;
  const [items, setItems] = useState(initial.items);
  const [at, setAt] = useState(0);
  const [waiting, setWaiting] = useState(initial.waiting);
  const [skipped, setSkipped] = useState<readonly UseKey[]>([]);
  const [answered, setAnswered] = useState<ReadonlyMap<string, Answered>>(new Map());
  const [ended, setEnded] = useState(initial.items.length === 0);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The words of a text that found no place: the image is gone from there, or somebody else has answered. */
  const [unsaved, setUnsaved] = useState<string | null>(null);
  /**
   * Every answer of the session that is not saved, by its image: the text, or null for a decoration. Kept
   * whatever the editor does next, and dropped only once that image is answered, so that the end says
   * „Allt er vistað“ only where it is so. The file is part of the key: in a list another may take its place.
   */
  const [left, setLeft] = useState<ReadonlyMap<string, string | null>>(new Map());
  const leave = (use: AltItem, text: string | null) => setLeft((before) => new Map(before).set(leftKey(use), text));
  const heading = useRef<HTMLDivElement>(null);
  const router = useRouter();
  /** What is typed at the image shown and not saved yet, for „Hætta í bili“. */
  const typed = useRef<string | null>(null);

  const item = ended ? undefined : items[at];
  const reviewed = [...answered.values()].reduce((n, a) => n + a.texts + a.decorative, 0);
  // Every one that waits counts the skipped ones too; these have not been shown yet.
  const unseen = Math.max(0, waiting - skipped.length);

  /** What was told of the last answer stays: at the round's end too, it is all that says that a text was not saved. */
  const advance = () => (at + 1 < items.length ? setAt(at + 1) : setEnded(true));

  /** Saves the answer; true once it is saved, or once it can't be answered there any more, which is told. */
  const answer = async (use: AltItem, said: AltAnswer): Promise<boolean> => {
    setBusy(true);
    setProblem(null);
    setUnsaved(null);
    const result = await answerAltAction(tenantSlug, { entryId: use.entryId, path: use.path, assetId: use.assetId }, said).catch(() => ({ ok: false, code: 'error' }) as const);
    setBusy(false);
    if (result.ok) {
      setLeft((before) => new Map([...before].filter(([key]) => key !== leftKey(use))));
      setAnswered((before) => {
        const was = before.get(use.entryId) ?? { texts: 0, decorative: 0, thumb: use.thumbUrl };
        return new Map(before).set(use.entryId, 'alt' in said ? { ...was, texts: was.texts + 1 } : { ...was, decorative: was.decorative + 1 });
      });
      setWaiting((n) => Math.max(0, n - 1));
      // A file with no text of its own has this one now (decision 116.4), so its next use in the round starts from it.
      if ('alt' in said) setItems((all) => all.map((one) => (one.assetId === use.assetId && one.defaultAlt === null ? { ...one, defaultAlt: said.alt } : one)));
      return true;
    }
    leave(use, 'alt' in said ? said.alt : null);
    if (result.code === 'gone') {
      // Somebody has answered it, or it has only moved in its list and still waits: the server has counted.
      if (result.waiting !== null) setWaiting(result.waiting);
      setProblem('gone');
      setUnsaved('alt' in said ? said.alt : null);
      return true;
    }
    setProblem(result.code === 'auth' || result.code === 'outdated' || result.code === 'locked' ? result.code : 'failed');
    return false;
  };

  const skip = (use: AltItem) => {
    if (typed.current !== null) leave(use, typed.current);
    setProblem(null);
    setUnsaved(null);
    setSkipped((before) => [...before, { entryId: use.entryId, path: use.path }].slice(-MAX_SKIPPED));
    advance();
  };

  /** The next images; `again`: from the start, those let pass included. */
  const next = async (again: boolean) => {
    setBusy(true);
    setProblem(null);
    setUnsaved(null);
    const passed = again ? [] : skipped;
    const result = await altRoundAction(tenantSlug, passed.map(({ entryId, path }) => ({ entryId, path }))).catch(() => ({ ok: false, code: 'error' }) as const);
    setBusy(false);
    if (!result.ok) return setProblem(result.code === 'auth' ? 'auth' : 'loadFailed');
    setSkipped(passed);
    setWaiting(result.round.waiting);
    setItems(result.round.items);
    setAt(0);
    setRound((n) => n + 1);
    setEnded(result.round.items.length === 0);
  };

  /** „Hætta í bili“: what was typed is saved first, and stays on the screen if it can't be. */
  const stop = async (use: AltItem) => {
    const text = typed.current;
    if (text !== null && !(await answer(use, { alt: text }))) return;
    if (text === null && answered.size === 0 && left.size === 0) router.push(libraryHref);
    else {
      if (text === null) setProblem(null);
      setEnded(true);
    }
  };

  // The round's end takes the focus, which the last answer's button had.
  useEffect(() => {
    const title = heading.current?.querySelector('h1');
    if (!ended || !title || (round === 0 && initial.items.length === 0)) return;
    title.tabIndex = -1;
    title.focus();
  }, [ended, round]);

  const back = (
    <Link href={libraryHref} className="back">
      <Icon name="chevronLeft" />
      {t.library.detail.back}
    </Link>
  );
  // What an answer came to is told at once, with its words; the end tells the words of every one that is not saved.
  const words = ended ? [...left.values()].filter((text) => text !== null) : problem === 'gone' && unsaved !== null ? [unsaved] : [];
  // At the end „gone“ is said only of the text it was: the others were not saved for reasons of their own.
  const why = ended && problem === 'gone' && words.some((text) => text !== unsaved) ? null : problem;
  const told =
    problem === null && words.length === 0 ? null : (
      <Notice as="div" tone={problem === null || problem === 'gone' ? 'info' : 'error'} role={problem === null || problem === 'gone' ? 'status' : 'alert'}>
        {why === null ? null : why === 'auth' ? t.editor.signedOut : why === 'gone' && !ended ? `${s.gone} ${s.goneNext}` : s[why]}
        {words.map((text, i) => (
          <p key={i}>
            {t.editor.notSaved}: „{text}“
          </p>
        ))}
        {problem === 'auth' ? (
          <div className="note-acts">
            <a href="/login" target="_blank" rel="noreferrer">
              {t.editor.signIn}
            </a>
          </div>
        ) : null}
      </Notice>
    );

  if (item === undefined) {
    const saved = left.size > 0 ? '' : waiting > 0 ? ` ${s.rest}` : ` ${s.allSaved}`;
    const lede = reviewed > 0 ? `${stillWaitingLine(waiting)}${saved}` : waiting === 0 ? s.doneBody : waitingLine(waiting);
    const more = unseen > 0 ? 'next' : skipped.length > 0 && waiting > 0 ? 'again' : null;
    return (
      <>
        <div ref={heading} className="alts-end">
          <PageHeader
            back={back}
            title={<span>{reviewed > 0 ? reviewedHeading(reviewed) : waiting === 0 ? s.done : s.title}</span>}
            actions={
              more === null ? undefined : (
                <Button disabled={busy} onClick={() => void next(more === 'again')}>
                  {more === 'again' ? s.again : unseen >= ROUND_SIZE ? s.next : s.nextFew}
                </Button>
              )
            }
          >
            <p className="lede">{lede}</p>
          </PageHeader>
        </div>
        <div className="alts">
          {told}
          {answered.size > 0 ? <RoundEntries key={round} tenantId={tenantId} tenantSlug={tenantSlug} answered={answered} /> : null}
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        back={back}
        title={s.title}
        actions={
          <Button disabled={busy} onClick={() => void stop(item)}>
            {s.stop}
          </Button>
        }
      >
        <p className="lede">
          {waitingLine(waiting)} <span className="alts-order">{s.order}</span>
        </p>
      </PageHeader>
      <div className="alts">
        <div className="alts-top">
          <span className="alts-seg" aria-hidden="true">
            {items.map((one, i) => (
              <i key={keyOf(one)} data-is={i < at ? 'done' : i === at ? 'now' : undefined} />
            ))}
          </span>
          <span className="help" aria-live="polite">
            {s.at.replace('{n}', String(at + 1)).replace('{total}', String(items.length))}
          </span>
        </div>
        {told}
        <section className="card alts-card" data-testid="alt-card">
          <div className="alts-img">
            {/* The next one is fetched while this one is answered, and only shown when its turn comes. */}
            {items.slice(at, at + 2).map((one, i) => (
              <UseImage key={`${round}:${keyOf(one)}`} item={one} original={`${libraryHref}/${one.assetId}/original`} hidden={i > 0} />
            ))}
          </div>
          <AltQuestion
            key={`${round}:${keyOf(item)}`}
            item={item}
            busy={busy}
            last={at + 1 === items.length}
            onAnswer={async (said) => {
              if (await answer(item, said)) advance();
            }}
            onSkip={() => skip(item)}
            typed={typed}
          />
        </section>
      </div>
    </>
  );
}

/** The image of a use: its thumbnail at once, and on a wide screen the original over it as it arrives. */
function UseImage({ item, original, hidden }: { item: AltItem; original: string; hidden: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="alts-pic" hidden={hidden}>
      {item.thumbUrl ? <img src={item.thumbUrl} alt="" /> : null}
      {failed ? null : (
        <picture>
          <source media="(min-width: 768px)" srcSet={original} />
          <img src={item.thumbUrl ?? original} alt="" onError={() => setFailed(true)} />
        </picture>
      )}
    </span>
  );
}

type QuestionProps = {
  item: AltItem;
  busy: boolean;
  last: boolean;
  onAnswer: (said: AltAnswer) => Promise<void>;
  onSkip: () => void;
  /** Told what is typed and not saved yet, or null. */
  typed: RefObject<string | null>;
};

/** The second click of a double click: it was meant for the image before, and would answer the next one unseen. */
const doubled = (e: MouseEvent): boolean => e.detail > 1;

function AltQuestion({ item, busy, last, onAnswer, onSkip, typed }: QuestionProps) {
  const s = t.library.alts;
  const id = useId();
  const start = item.defaultAlt ?? '';
  const [text, setText] = useState(start);
  const paste = useLostPaste(MAX_ALT_LENGTH);
  const field = useRef<HTMLTextAreaElement>(null);
  const alt = altLine(text);
  typed.current = alt !== altLine(start) && alt !== '' ? alt : null;

  // Ready to type, where a keyboard is there: on a touch screen its keyboard would cover the image. After a
  // save that failed too, since the button that had the focus was disabled meanwhile.
  useEffect(() => {
    if (busy || (window.matchMedia?.('(pointer: coarse)').matches ?? false)) return;
    field.current?.focus();
  }, [busy]);

  const save = () => {
    if (!busy && alt !== '') void onAnswer({ alt });
  };
  return (
    <form
      className="alts-side"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="alts-ctx">
        <span className="help">{[item.typeLabel, item.place].filter(Boolean).join(' · ')}</span>
        <a href={item.href} target="_blank" rel="noreferrer" className={item.title ? undefined : 'text-muted'}>
          {item.title ?? t.entries.untitled}
        </a>
        <StatusBadge tone={item.state.tone}>{item.state.label}</StatusBadge>
      </div>
      <div className="alts-q">
        <label htmlFor={id}>{s.question}</label>
        <textarea
          ref={field}
          id={id}
          value={text}
          maxLength={MAX_ALT_LENGTH}
          readOnly={busy}
          aria-describedby={fieldHelpId(id)}
          onPaste={paste.taking(setText)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // An alt text is one line: Enter saves it.
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            // Held down, it would go on to save the next image's text unseen.
            if (!e.repeat) save();
          }}
        />
        <span id={fieldHelpId(id)} className="help">
          {start !== '' && text === start ? s.fromLibrary : s.help}
        </span>
        <LostText text={paste.lost} onDismiss={paste.forget} />
      </div>
      <div className="alts-say">
        <b>{s.readAloud}</b>
        {alt === '' ? <span className="text-muted">{s.readsNothing}</span> : s.reads.replace('{alt}', () => alt)}
      </div>
      <div className="alts-acts">
        <Button type="submit" variant="ink" disabled={busy || alt === ''} onClick={(e) => doubled(e) && e.preventDefault()}>
          {last ? s.saveLast : s.save}
        </Button>
        <Button disabled={busy} onClick={(e) => doubled(e) || void onAnswer({ decorative: true })}>
          {s.decorative}
        </Button>
        <Button variant="quiet" disabled={busy} onClick={(e) => doubled(e) || onSkip()}>
          {s.skip}
        </Button>
      </div>
      <p className="help alts-foot">{s.decorativeHelp}</p>
    </form>
  );
}

/** The entries answered in this session, as they can be published now. */
function RoundEntries({ tenantId, tenantSlug, answered }: { tenantId: string; tenantSlug: string; answered: ReadonlyMap<string, Answered> }) {
  const s = t.library.alts;
  const [entries, setEntries] = useState<SeveralEntry[] | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const read = async () => {
      const ids = [...answered.keys()];
      const found: SeveralEntry[] = [];
      for (let i = 0; i < ids.length; i += ENTRIES_AT_ONCE) {
        const result = await altEntriesAction(tenantSlug, ids.slice(i, i + ENTRIES_AT_ONCE));
        if (!result.ok) throw new Error(result.code);
        found.push(...result.entries);
      }
      return found;
    };
    setEntries(null);
    read().then(
      (found) => live && setEntries(found),
      () => live && setEntries('failed'),
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  if (entries === null) return null;
  if (entries === 'failed')
    return (
      <Notice as="div" tone="error" role="alert">
        {s.entriesFailed}
        <div className="note-acts">
          <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
            {t.editor.retry}
          </Button>
        </div>
      </Notice>
    );
  return (
    <PublishSeveral
      tenantId={tenantId}
      entries={entries}
      readyBody={s.readyBody}
      note={(id) => {
        const a = answered.get(id);
        return a ? answeredCount(a.texts, a.decorative) : null;
      }}
      thumbs={Object.fromEntries([...answered].flatMap(([id, a]) => (a.thumb ? [[id, a.thumb]] : [])))}
    />
  );
}

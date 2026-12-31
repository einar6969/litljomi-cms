'use client';

import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { counted } from '@/editor/overview';
import { asksFor } from '@/editor/media/requests/words';
import { t } from '@/i18n/is';
import { formatDayHeading } from '@/lib/icelandic-date';
import { showsSomething } from '@/lib/link';
import { errorOf, postByLink, type LinkAnswer } from '@/lib/link-fetch';
import { PHOTO_TYPES, PLACES_MAX, SENDER_NAME_MAX, type PhotoRequestInfo } from '@/lib/photo-request';
import { Button } from '@/ui/Button';
import { Field, fieldErrorId } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { PhotoSender, putPhoto, type PhotoLine, type SenderDeps, type SenderView } from './photo-sender';

const s = t.photoRequests.sender;

/** From here on the page says how many more photos there is room for. */
const NEARLY_FULL = PLACES_MAX / 4;

/**
 * How long each route may take. `arrived` waits its turn behind other files and then reads this one; given up too soon,
 * it would only be asked again and stand in the line twice.
 */
const LIMIT_MS = { open: 20_000, place: 20_000, arrived: 60_000 } as const;
const post = (act: 'open' | 'place' | 'arrived', body: Record<string, unknown>): Promise<LinkAnswer> => postByLink(`/api/photo-request/${act}`, body, LIMIT_MS[act]);
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

type Seen = { at: 'loading' } | { at: 'ended' } | { at: 'failed' } | { at: 'open'; asked: PhotoRequestInfo };

/** What a photo request's link shows: what is asked, whose site it is, and the way to send. Nothing that was sent is shown again but its name. */
export function PhotoRequestPage({ request = post, put = putPhoto, pause = wait }: { request?: typeof post; put?: SenderDeps['put']; pause?: SenderDeps['wait'] }) {
  const [seen, setSeen] = useState<Seen>({ at: 'loading' });
  const [key, setKey] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const retried = useRef(false);
  const read = useCallback(
    async (of: string) => {
      setSeen({ at: 'loading' });
      const answer = await request('open', { key: of });
      // Another address was opened in this tab meanwhile.
      if (window.location.hash.slice(1) !== of) return;
      // A 200 whose body could not be read (the time ran out as it came) is no answer.
      if (answer.status === 200 && answer.body !== null && typeof answer.body === 'object') setSeen({ at: 'open', asked: answer.body as PhotoRequestInfo });
      else if (answer.status === 200) setSeen({ at: 'failed' });
      else setSeen({ at: errorOf(answer) === 'ended' ? 'ended' : 'failed' });
    },
    [request],
  );
  useEffect(() => {
    const look = () => {
      const found = window.location.hash.slice(1);
      setKey(found);
      if (found === '') setSeen({ at: 'ended' });
      else void read(found);
    };
    look();
    window.addEventListener('hashchange', look);
    return () => window.removeEventListener('hashchange', look);
  }, [read]);

  // „Reyna aftur“ went with what it was in.
  useEffect(() => {
    if (!retried.current || seen.at === 'loading') return;
    retried.current = false;
    heading.current?.focus();
  }, [seen]);

  if (seen.at === 'loading')
    return (
      <>
        <h1>{s.title}</h1>
        <p className="lede" role="status">
          {s.loading}
        </p>
      </>
    );
  if (seen.at === 'ended') return <h1 ref={heading} tabIndex={-1}>{s.ended}</h1>;
  if (seen.at === 'failed')
    return (
      <>
        <h1 ref={heading} tabIndex={-1}>
          {s.title}
        </h1>
        <Notice tone="error" role="alert">
          {s.failed}
        </Notice>
        <Button
          className="btn-wide"
          onClick={() => {
            retried.current = true;
            void read(key);
          }}
        >
          {s.again}
        </Button>
      </>
    );
  return <Send key={key} heading={heading} linkKey={key} asked={seen.asked} request={request} put={put} pause={pause} />;
}

const NOTHING = (left: number): SenderView => ({ lines: [], left, dropped: 0, ended: false, busy: false });

function Send({ heading, linkKey, asked, request, put, pause }: { heading: RefObject<HTMLHeadingElement | null>; linkKey: string; asked: PhotoRequestInfo; request: typeof post; put: SenderDeps['put']; pause: SenderDeps['wait'] }) {
  const id = useId();
  const [view, setView] = useState(() => NOTHING(asked.places_left));
  const [name, setName] = useState('');
  const [nameless, setNameless] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const instead = useRef<HTMLDivElement>(null);
  const queue = useRef<PhotoSender | null>(null);
  const site = (words: string) => words.replace('{site}', () => asked.workspace);

  const getQueue = () => (queue.current ??= new PhotoSender(linkKey, asked.places_left, { post: request, put, wait: pause, onChange: setView }));

  // Another link opened in this tab: nothing goes on being sent that no line tells of.
  useEffect(
    () => () => {
      queue.current?.cancel();
      queue.current = null;
    },
    [],
  );

  // The browser's own question, only while something would be lost.
  useEffect(() => {
    if (!view.busy) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [view.busy]);

  const choose = () => {
    if (showsSomething(name)) return chooser.current?.click();
    setNameless(true);
    nameField.current?.focus();
  };
  const add = (files: FileList | null) => {
    if (!files?.length) return;
    getQueue().add([...files], name.trim());
    // On a phone what was chosen would stand below the screen's edge.
    requestAnimationFrame(() => status.current?.scrollIntoView?.({ block: 'nearest' }));
  };

  const shapes = asksFor(asked);
  const { lines, left, dropped, ended } = view;
  const full = left === 0 && !ended;
  const noMore = ended || (full && !view.busy);
  // „Velja myndir“ goes, perhaps with the focus: what stands in its place takes it, unless it is elsewhere.
  useEffect(() => {
    if (noMore && lines.length > 0 && (document.activeElement === null || document.activeElement === document.body)) instead.current?.focus({ preventScroll: true });
    // As it goes, not at each line after.
  }, [noMore]);
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        {site(s.heading)}
      </h1>
      <div className="shp-q pho-asked">
        <h2>{s.asked}</h2>
        <p>{asked.asked}</p>
        <ul>
          {shapes.map((line) => (
            <li key={line}>{line}</li>
          ))}
          <li suppressHydrationWarning>{s.until.replace('{day}', formatDayHeading(`${asked.last_day}T00:00:00Z`, new Date()))}</li>
        </ul>
      </div>
      <Field label={s.name} htmlFor={`${id}-name`} error={nameless ? s.needName : undefined}>
        <input
          ref={nameField}
          id={`${id}-name`}
          type="text"
          autoComplete="name"
          required
          maxLength={SENDER_NAME_MAX}
          value={name}
          aria-invalid={nameless ? true : undefined}
          aria-describedby={nameless ? fieldErrorId(`${id}-name`) : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setNameless(false);
          }}
        />
      </Field>
      <div className="pho-terms" id={`${id}-terms`}>
        <p>{site(s.rights)}</p>
        <p>{site(s.reach)}</p>
        <p>{s.kept}</p>
      </div>
      <div className="pho-send">
        <input
          ref={chooser}
          type="file"
          accept={PHOTO_TYPES.join(',')}
          multiple
          hidden
          data-testid="photo-chooser"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
        />
        {noMore ? (
          <div ref={instead} tabIndex={-1}>
            {ended ? (
              <Notice tone="warning" role="alert">
                {s.endedMeanwhile}
              </Notice>
            ) : (
              <Notice>{s.noneLeft}</Notice>
            )}
          </div>
        ) : (
          <>
            <Button variant="ink" className="btn-wide" aria-disabled={full || undefined} aria-describedby={`${id}-rules ${id}-terms`} onClick={() => (full ? undefined : choose())}>
              <Icon name="images" />
              {lines.length > 0 ? s.chooseMore : s.choose}
            </Button>
            <p id={`${id}-rules`} className="help">
              {s.rules}
            </p>
            {left <= NEARLY_FULL ? <p className="help">{full ? s.noneLeft : counted(left, s.left)}</p> : null}
          </>
        )}
      </div>
      <div ref={status} className="pho-status">
        {/* Both there from the start, so that what they come to say is announced. */}
        <p role="status" className="pho-said">
          {lines.length > 0 ? saidOf(view) : ''}
        </p>
        <div aria-live="polite" className="pho-dropped">
          {dropped > 0 ? <Notice tone="warning">{counted(dropped, s.dropped)}</Notice> : null}
        </div>
        {lines.length > 0 ? <Lines id={id} lines={lines} again={(line) => getQueue().again(line)} /> : null}
      </div>
    </>
  );
}

/** How far it has come; at the end, how many arrived, and how many did not. */
function saidOf({ lines, busy }: SenderView): string {
  const arrived = lines.filter((line) => line.state === 'arrived').length;
  // One whose fate isn't known is in neither count: its own line says so.
  const failed = lines.filter((line) => line.state === 'failed' && line.reason !== 'unsure').length;
  if (busy) return s.running.replace('{done}', String(arrived)).replace('{total}', String(lines.length - failed));
  return [arrived > 0 ? counted(arrived, s.arrivedAll) : '', failed > 0 ? counted(failed, s.failedSome) : ''].filter(Boolean).join(' ');
}

const stateText = ({ state, progress, reason }: PhotoLine): string => (state === 'failed' ? s.reasons[reason ?? 'connection'] : state === 'sending' ? s.sending.replace('{p}', String(progress)) : s[state]);

function Lines({ id, lines, again }: { id: string; lines: readonly PhotoLine[]; again: (key: number) => void }) {
  return (
    <section aria-labelledby={`${id}-list`}>
      <h2 id={`${id}-list`} className="sr-only">
        {s.list}
      </h2>
      <ul className="lib-up-list pho-lines">
        {lines.map((line) => (
          <li key={line.key} data-state={line.state} data-testid="photo-line" tabIndex={-1}>
            {line.state === 'arrived' ? (
              <svg className="ic ic-line up-check" viewBox="0 0 24 24" aria-hidden="true">
                <path pathLength={1} d="M4 12.5 9 17.5 20 6.5" />
              </svg>
            ) : (
              <Icon name={line.state === 'failed' ? 'alert' : 'images'} />
            )}
            <span className="pho-line-t">
              <span className="lib-up-name">{line.name}</span>
              <span className={line.state === 'failed' ? 'err' : 'help'}>{stateText(line)}</span>
              {line.state === 'sending' ? (
                <span className="up-bar" aria-hidden="true">
                  <i style={{ transform: `scaleX(${line.progress / 100})` }} />
                </span>
              ) : null}
            </span>
            {line.again ? (
              <Button
                size="sm"
                onClick={(e) => {
                  // The button goes as it is pressed.
                  e.currentTarget.closest('li')?.focus();
                  again(line.key);
                }}
                aria-label={`${s.again}: ${line.name}`}
              >
                {s.again}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

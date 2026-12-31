'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { openBlankTab, type PreviewTab } from '@/lib/blank-tab';
import { ANSWER_COMMENT_MAX, ANSWER_NAME_MAX, showsSomething, type SharedPreviewInfo, type Verdict } from '@/lib/shared-preview';
import { Button } from '@/ui/Button';
import { Field, fieldErrorId } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { openedCopy, type OpenedCopy } from './opened-copy';

const r = t.sharedPreview.reader;

type Answer = { status: number; body: unknown };

/** The key goes in the body, never in an address. No cookie is sent: it is no session that opens a link. */
async function post(act: 'read' | 'open' | 'answer', body: Record<string, unknown>): Promise<Answer> {
  try {
    const res = await fetch(`/api/shared-preview/${act}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

type Trouble = 'changed' | 'full' | 'unavailable' | 'failed';
const troubleOf = ({ body }: Answer): Trouble | 'ended' => {
  const code = (body as { error?: unknown } | null)?.error;
  return code === 'ended' || code === 'changed' || code === 'full' || code === 'unavailable' ? code : 'failed';
};

type Seen = { at: 'loading' } | { at: 'ended' } | { at: 'failed' } | { at: 'open'; link: SharedPreviewInfo; kept: OpenedCopy };

/** What a link shows: the question, the way to the preview, and the answer. */
export function SharedPreviewReader({ request = post, openTab = openBlankTab, navigateHere = (url) => window.location.assign(url) }: { request?: typeof post; openTab?: () => PreviewTab | null; navigateHere?: (url: string) => void }) {
  const [seen, setSeen] = useState<Seen>({ at: 'loading' });
  const [key, setKey] = useState<string | null>(null);
  const read = useCallback(
    async (of: string) => {
      setSeen({ at: 'loading' });
      const [answer, kept] = await Promise.all([request('read', { key: of }), openedCopy(of)]);
      // Another address was opened in this tab meanwhile.
      if (window.location.hash.slice(1) !== of) return;
      if (answer.status === 200) setSeen({ at: 'open', link: answer.body as SharedPreviewInfo, kept });
      else setSeen({ at: troubleOf(answer) === 'ended' ? 'ended' : 'failed' });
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

  if (seen.at === 'loading')
    return (
      <Head>
        <p className="lede" role="status">
          {r.loading}
        </p>
      </Head>
    );
  if (seen.at === 'ended')
    return (
      <Head title={r.ended} takesFocus>
        <p className="lede">{r.endedBody}</p>
      </Head>
    );
  if (seen.at === 'failed' || key === null)
    return (
      <Head>
        <Notice tone="error" role="alert">
          {r.failed}
        </Notice>
        <Button className="btn-wide" onClick={() => key !== null && void read(key)}>
          {r.retry}
        </Button>
      </Head>
    );
  return <Open key={key} linkKey={key} link={seen.link} kept={seen.kept} request={request} openTab={openTab} navigateHere={navigateHere} onEnded={() => setSeen({ at: 'ended' })} />;
}

/** The page's heading. `takesFocus`: it stands where something with the focus was. */
function Head({ title = r.title, takesFocus = false, children }: { title?: string; takesFocus?: boolean; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takesFocus) heading.current?.focus();
  }, [takesFocus]);
  return (
    <>
      <h1 ref={heading} tabIndex={takesFocus ? -1 : undefined}>
        {title}
      </h1>
      {children}
    </>
  );
}

function Open({ linkKey: key, link, kept, request, openTab, navigateHere, onEnded }: { linkKey: string; link: SharedPreviewInfo; kept: OpenedCopy; request: typeof post; openTab: () => PreviewTab | null; navigateHere: (url: string) => void; onEnded: () => void }) {
  const id = useId();
  // An answer belongs to the version seen: `opened` is the copy opened from this page, and `current` the one the link
  // shows, as far as is known; null once the server has said that it is another.
  const [opened, setOpened] = useState(kept.read);
  const [current, setCurrent] = useState<number | null>(link.copy);
  const [busy, setBusy] = useState<'opening' | 'sending' | null>(null);
  const [openTrouble, setOpenTrouble] = useState<Trouble | null>(null);
  const [sendTrouble, setSendTrouble] = useState<Trouble | null>(null);
  const [asked, setAsked] = useState(false);
  const [sent, setSent] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [name, setName] = useState('');
  const [comment, setComment] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // Why no answer can be sent yet.
  const waits = opened === null ? 'openFirst' : opened !== current ? 'changed' : null;

  const open = async () => {
    if (busy) return;
    // In the click itself, before anything is waited for.
    const tab = openTab();
    setBusy('opening');
    setOpenTrouble(null);
    const answer = await request('open', { key });
    setBusy(null);
    const body = answer.body as { url?: unknown; copy?: unknown } | null;
    if (answer.status === 200 && typeof body?.url === 'string' && /^https?:\/\//.test(body.url) && typeof body.copy === 'number') {
      kept.write(body.copy);
      setOpened(body.copy);
      setCurrent(body.copy);
      setSendTrouble(null);
      if (tab) tab.navigate(body.url);
      else navigateHere(body.url);
      return;
    }
    tab?.close();
    const trouble = troubleOf(answer);
    if (trouble === 'ended') onEnded();
    else setOpenTrouble(trouble);
  };

  const missing = {
    verdict: verdict === null ? r.choose : undefined,
    name: !showsSomething(name) ? r.needName : undefined,
    comment: verdict === 'change' && !showsSomething(comment) ? r.needComment : undefined,
  };
  const errors: Partial<typeof missing> = asked ? missing : {};
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setSendTrouble(null);
    setAsked(true);
    const first = missing.verdict ? 'input[type="radio"]' : missing.name ? 'input[type="text"]' : missing.comment ? 'textarea' : null;
    if (first) return form.current?.querySelector<HTMLElement>(first)?.focus();
    // The button that opens the preview is described by what the answer waits for.
    if (waits) return opener.current?.focus();
    setBusy('sending');
    const answer = await request('answer', { key, copy: opened, name: name.trim(), verdict, ...(!showsSomething(comment) ? {} : { comment: comment.trim() }) });
    setBusy(null);
    if (answer.status === 200) return setSent(true);
    const trouble = troubleOf(answer);
    if (trouble === 'ended') onEnded();
    else if (trouble === 'changed') {
      setCurrent(null);
      opener.current?.focus();
    } else setSendTrouble(trouble);
  };

  if (sent)
    return (
      <Head title={r.thanks} takesFocus>
        <p className="lede">{r.thanksBody.replace('{site}', () => link.workspace)}</p>
        <Button
          className="btn-wide"
          onClick={() => {
            setSent(false);
            setAsked(false);
            setVerdict(null);
            setComment('');
          }}
        >
          {r.again}
        </Button>
      </Head>
    );
  return (
    <Head>
      <p className="lede">{r.intro.replace('{site}', () => link.workspace)}</p>
      <div className="shp-q">
        <h2>{r.question}</h2>
        <p>{link.question}</p>
      </div>
      <div className="shp-open">
        {/* One button in ink at a time: this one until there is something to answer. */}
        <Button ref={opener} variant={waits ? 'ink' : 'secondary'} className="btn-wide" aria-disabled={busy !== null || undefined} aria-describedby={waits ? `${id}-waits ${id}-note` : `${id}-note`} onClick={() => void open()}>
          {busy === 'opening' ? r.opening : opened !== null ? r.openAgain : r.open}
          <Icon name="arrowUpRight" />
          <span className="sr-only">{t.preview.newTab}</span>
        </Button>
        <p id={`${id}-note`} className="help">
          {r.note}
        </p>
        {openTrouble ? (
          <Notice tone="error" role="alert">
            {r[openTrouble]}
          </Notice>
        ) : null}
      </div>
      <form ref={form} className="auth-form shp-form" noValidate onSubmit={(e) => void send(e)}>
        <h2>{r.answer}</h2>
        <fieldset className="fld" aria-describedby={errors.verdict ? fieldErrorId(`${id}-verdict`) : undefined}>
          <legend className="sr-only">{r.answer}</legend>
          <div className="seg shp-seg">
            {(['ok', 'change'] as const).map((value) => (
              <label key={value}>
                <input type="radio" name={`${id}-verdict`} value={value} checked={verdict === value} onChange={() => setVerdict(value)} />
                <span className="seg-text" data-text={r[value]}>
                  {r[value]}
                </span>
              </label>
            ))}
          </div>
          {errors.verdict ? (
            <span id={fieldErrorId(`${id}-verdict`)} role="alert" className="err">
              {errors.verdict}
            </span>
          ) : null}
        </fieldset>
        <Field label={r.name} htmlFor={`${id}-name`} error={errors.name}>
          <input id={`${id}-name`} type="text" autoComplete="name" required maxLength={ANSWER_NAME_MAX} value={name} readOnly={busy === 'sending'} aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? fieldErrorId(`${id}-name`) : undefined} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={verdict === 'change' ? r.whatChange : `${r.comment} ${r.optional}`} htmlFor={`${id}-comment`} error={errors.comment}>
          <textarea id={`${id}-comment`} rows={4} required={verdict === 'change'} maxLength={ANSWER_COMMENT_MAX} value={comment} readOnly={busy === 'sending'} aria-invalid={errors.comment ? true : undefined} aria-describedby={errors.comment ? fieldErrorId(`${id}-comment`) : undefined} onChange={(e) => setComment(e.target.value)} />
        </Field>
        {sendTrouble ? (
          <Notice tone="error" role="alert">
            {r[sendTrouble]}
          </Notice>
        ) : null}
        {waits ? (
          <Notice id={`${id}-waits`} tone={waits === 'changed' || asked ? 'warning' : 'info'}>
            {r[waits]}
          </Notice>
        ) : null}
        <Button type="submit" variant={waits ? 'secondary' : 'ink'} aria-disabled={busy !== null || undefined} aria-describedby={waits ? `${id}-waits ${id}-seen` : `${id}-seen`}>
          {busy === 'sending' ? r.sending : r.send}
        </Button>
        <p id={`${id}-seen`} className="help">
          {r.seenBy}
        </p>
      </form>
    </Head>
  );
}

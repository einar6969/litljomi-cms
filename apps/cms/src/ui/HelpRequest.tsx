'use client';

import { createContext, Suspense, use, useContext, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { HELP_TEXT_MAX, type HelpRequest, type HelpResult } from '@/lib/help-request';
import { Button } from './Button';
import { Field, fieldErrorId, fieldHelpId } from './Field';

/**
 * The request for help inside the „Hjálp“ dialog (SV-01; decision 113, point 3): a few words, sent to
 * Litljómi with the page they were written on. It is offered only inside a tenant whose switch
 * `help_request` is on: the tenant's layout asks once, with the editor's own session, and hands the answer
 * down as a promise, so no page waits for it. Anywhere else, and until that answer is yes, the dialog is
 * as it was: the address to copy or write to, which stays under the form as the other way.
 */
type Offer = {
  /** Whether the form is offered: the layout's answer, still on its way or settled. Never rejects. */
  offered: Promise<boolean> | boolean;
  /** The tenant's server action, bound to the tenant by the layout. */
  send: (request: HelpRequest) => Promise<HelpResult>;
};

const HelpRequestContext = createContext<Offer | null>(null);

/** Around a tenant's pages (its layout): what `HelpRequestForm` reads wherever the dialog is opened from. */
export function HelpRequests({ offered, send, children }: Offer & { children: ReactNode }) {
  const offer = useMemo(() => ({ offered, send }), [offered, send]);
  return <HelpRequestContext.Provider value={offer}>{children}</HelpRequestContext.Provider>;
}

/** Told as a request is sent, and once it is answered: the dialog can't be closed in between (ui/HelpDialog). */
type OnSending = (sending: boolean) => void;

/** The form, or nothing: outside a tenant, with the switch off, and while the answer is still on its way. */
export function HelpRequestForm({ onSending }: { onSending: OnSending }) {
  const offer = useContext(HelpRequestContext);
  if (offer === null) return null;
  return (
    <Suspense fallback={null}>
      <Offered offer={offer} onSending={onSending} />
    </Suspense>
  );
}

function Offered({ offer, onSending }: { offer: Offer; onSending: OnSending }) {
  const on = typeof offer.offered === 'boolean' ? offer.offered : use(offer.offered);
  return on ? <Form send={offer.send} onSending={onSending} /> : null;
}

/**
 * The longest the form waits for an answer. The dialog is locked meanwhile, and a connection that hangs
 * would keep it so until the page is reloaded. It is longer than one stall of the server's own attempt
 * at the mail (about 25 s, and 35 s for the SMTP timeouts together), so that the form seldom says „Ekki
 * tókst“ about a request that is still on its way. Seldom, not never: a mail server slow at every reply,
 * or an answer lost on the editor's own connection, can still leave a request sent and reported as
 * failed, and trying again then sends a second. The receipt tells the editor which arrived, and the
 * limit of five an hour bounds it.
 */
const WAIT_MS = 45_000;

/** The answer, or a failure once the wait is over; an answer that comes later is not heard. */
async function answerWithin(answer: Promise<HelpResult>): Promise<HelpResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<HelpResult>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, code: 'error' }), WAIT_MS);
  });
  try {
    return await Promise.race([answer, over]);
  } finally {
    clearTimeout(timer);
  }
}

type State = 'writing' | 'sending' | 'sent' | 'failed' | 'rate_limited' | 'unavailable';
type Failure = Extract<HelpResult, { ok: false }>['code'];

/** What a refusal leaves the form in: `unavailable` where trying again can't succeed (signed out, or no longer offered). */
const stateAfter = (code: Failure): State => (code === 'rate_limited' ? 'rate_limited' : code === 'auth' || code === 'off' ? 'unavailable' : 'failed');

function Form({ send, onSending }: { send: Offer['send']; onSending: OnSending }) {
  const r = t.app.helpDialog.request;
  const id = useId();
  const [text, setText] = useState('');
  const [state, setState] = useState<State>('writing');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state === 'sending' || text.trim() === '') return;
    setState('sending');
    onSending(true);
    let result: HelpResult;
    try {
      result = await answerWithin(send({ text, path: window.location.pathname, width: window.innerWidth, height: window.innerHeight }));
    } catch {
      result = { ok: false, code: 'error' };
    }
    onSending(false);
    if (result.ok) {
      setText('');
      setState('sent');
    } else setState(stateAfter(result.code));
  }

  if (state === 'sent') {
    return (
      <p className="help-request-sent" role="status" data-testid="help-request-sent">
        {r.sent}
      </p>
    );
  }
  // What went wrong is said in place, and the words stay in the box.
  const error = state === 'failed' ? r.failed : state === 'rate_limited' ? r.rateLimited : state === 'unavailable' ? r.unavailable : undefined;
  return (
    <>
      <form className="help-request" onSubmit={(event) => void submit(event)} data-testid="help-request">
        <Field label={r.label} htmlFor={id} help={r.attached} error={error}>
          <textarea
            id={id}
            rows={4}
            maxLength={HELP_TEXT_MAX}
            value={text}
            // What was sent is what stands here: words added meanwhile would go as it arrives.
            readOnly={state === 'sending'}
            onChange={(event) => {
              setText(event.target.value);
              setState('writing');
            }}
            aria-describedby={error === undefined ? fieldHelpId(id) : `${fieldHelpId(id)} ${fieldErrorId(id)}`}
            aria-invalid={error === undefined ? undefined : true}
          />
        </Field>
        <Button type="submit" variant="ink" disabled={state === 'sending' || text.trim() === ''}>
          {state === 'sending' ? r.sending : r.send}
        </Button>
      </form>
      <p className="help-request-or">{r.or}</p>
    </>
  );
}

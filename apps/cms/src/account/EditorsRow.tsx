'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { cancelInvitationAction, inviteEditorAction, type InviteActionResult } from '@/app/(editor)/t/[tenant]/editor-actions';
import { t } from '@/i18n/is';
import { formatDayMonth } from '@/lib/icelandic-date';
import { Button } from '@/ui/Button';
import { Field, describedByOf } from '@/ui/Field';
import { Notice } from '@/ui/Notice';
import { useHydrated } from '@/ui/useHydrated';
import type { EditorList, Invitation } from './editors';

export type EditorsRowProps = {
  /** The tenant's slug, for the actions. */
  tenant: string;
  /** Null when the list couldn't be read: the row says so, and the page works otherwise. */
  list: EditorList | null;
};

type Said = { tone: 'success' | 'error'; text: string };
const FIELD_ID = 'invite-email';
const withEmail = (text: string, email: string): string => text.replace('{email}', () => email);

/** What an invitation's answer says to the inviter, or null when it was sent. */
function refusal(answer: InviteActionResult, email: string): string | null {
  if (!answer.ok) return answer.code === 'invalid' ? t.editors.invalidEmail : t.editors.sendFailed;
  switch (answer.result) {
    case 'sent':
      return null;
    case 'already_editor':
      return withEmail(t.editors.alreadyEditor, email);
    case 'revoked':
      return t.editors.revoked;
    case 'rate_limited':
      return t.editors.rateLimited;
    case 'send_failed':
      return t.editors.sendFailed;
  }
}

/** How an invitation stands, as its line says it. */
function standing({ state, requestedAt }: Invitation): string {
  if (state === 'expired') return t.editors.pendingExpired;
  if (state === 'failed') return t.editors.pendingFailed;
  if (state === 'sending') return t.editors.sending;
  return t.editors.pendingSent.replace('{date}', () => formatDayMonth(requestedAt));
}

/**
 * The account page's „Ritstjórar“ row inside a tenant (decision 94): its editors by name and address,
 * the invitations that wait, each to be sent again or cancelled, and „Bjóða ritstjóra“, which opens its
 * field in place as the name row does. Cancelling acts at once: the person can be invited again. What
 * an action did is said under the list, and the page is rendered again with what the server now holds.
 */
export function EditorsRow({ tenant, list }: EditorsRowProps) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const opener = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const moved = useRef<'form' | 'button' | null>(null);

  useEffect(() => {
    if (moved.current === 'form') field.current?.focus();
    if (moved.current === 'button') opener.current?.focus();
    moved.current = null;
  }, [open]);

  const toggle = (next: boolean) => {
    moved.current = next ? 'form' : 'button';
    setOpen(next);
  };

  /** Runs one action at a time, and renders the page again with what the server then holds. */
  async function run<T>(action: () => Promise<T>, failed: T): Promise<T | null> {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    setSaid(null);
    let answer = failed;
    try {
      answer = await action();
    } catch {
      // No answer from the server: said as a failure.
    }
    running.current = false;
    setBusy(false);
    router.refresh();
    return answer;
  }

  const invite = (email: string) => run<InviteActionResult>(() => inviteEditorAction(tenant, email), { ok: false, code: 'error' });

  async function resend({ email }: Invitation) {
    const answer = await invite(email);
    if (answer === null) return;
    const refused = refusal(answer, email);
    setSaid(refused === null ? { tone: 'success', text: withEmail(t.editors.sent, email) } : { tone: 'error', text: refused });
  }

  async function cancel({ id }: Invitation) {
    const answer = await run(() => cancelInvitationAction(tenant, id), { ok: false, code: 'error' } as const);
    if (answer === null) return;
    if (!answer.ok) setSaid({ tone: 'error', text: t.editors.cancelFailed });
    else {
      setSaid({ tone: 'success', text: answer.result === 'cancelled' ? t.editors.cancelled : t.editors.alreadyAccepted });
      // The row, and the button pressed, are gone: the focus stays in the section, on its button, or in the form if it is open.
      (opener.current ?? field.current)?.focus();
    }
  }

  return (
    <>
      {list === null ? (
        <Notice tone="error">{t.editors.loadFailed}</Notice>
      ) : (
        <ul className="acct-eds" data-testid="editors">
          {list.editors.map(({ id, name, email }) => (
            <li key={id} className="acct-ed">
              <div className="acct-ed-t">
                <span className="srow-v">{name ?? email}</span>
                {name === null ? null : <span className="acct-ed-s">{email}</span>}
              </div>
            </li>
          ))}
          {list.invitations.map((invitation) => (
            <li key={invitation.id} className="acct-ed" data-testid="invitation">
              <div className="acct-ed-t" id={`invitation-${invitation.id}`}>
                <span className="srow-v">{invitation.email}</span>
                <span className="acct-ed-s">{standing(invitation)}</span>
              </div>
              <div className="acct-act">
                <Button size="sm" disabled={!hydrated || busy} aria-describedby={`invitation-${invitation.id}`} onClick={() => void resend(invitation)}>
                  {t.editors.resend}
                </Button>
                <Button size="sm" variant="quiet" disabled={!hydrated || busy} aria-describedby={`invitation-${invitation.id}`} onClick={() => void cancel(invitation)}>
                  {t.editors.cancel}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <InviteForm
          inputRef={field}
          busy={busy}
          invite={invite}
          onSent={(email) => {
            setSaid({ tone: 'success', text: withEmail(t.editors.sent, email) });
            toggle(false);
          }}
          onCancel={() => toggle(false)}
        />
      ) : list === null ? null : (
        <div className="acct-act">
          <Button
            ref={opener}
            onClick={() => {
              setSaid(null);
              toggle(true);
            }}
          >
            {t.editors.invite}
          </Button>
        </div>
      )}
      {/* Always in the page, so a screen reader hears the message when it arrives. */}
      <div role="status" className="acct-status">
        {said ? <Notice tone={said.tone}>{said.text}</Notice> : null}
      </div>
    </>
  );
}

type FormProps = {
  inputRef: React.RefObject<HTMLInputElement | null>;
  busy: boolean;
  invite: (email: string) => Promise<InviteActionResult | null>;
  onSent: (email: string) => void;
  onCancel: () => void;
};

/** The address, and nothing else: the invited person gives their own name and password. A refusal is said under the field and keeps what was typed. */
function InviteForm({ inputRef, busy, invite, onSent, onCancel }: FormProps) {
  const [error, setError] = useState<string | null>(null);
  const hydrated = useHydrated();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email') ?? '').trim().toLowerCase();
    setError(null);
    const answer = await invite(email);
    if (answer === null) return;
    const refused = refusal(answer, email);
    if (refused === null) {
      onSent(email);
      return;
    }
    setError(refused);
    inputRef.current?.focus();
  }

  // `noValidate`: the address is checked on the server and refused in our own words.
  return (
    <form method="post" noValidate onSubmit={submit} className="acct-form">
      <Field label={t.login.emailLabel} htmlFor={FIELD_ID} help={t.editors.emailHelp} error={error ?? undefined}>
        <input
          ref={inputRef}
          id={FIELD_ID}
          name="email"
          type="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
          aria-required="true"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedByOf(FIELD_ID, { help: t.editors.emailHelp, error: error ?? undefined })}
        />
      </Field>
      <div className="acct-act">
        <Button type="submit" variant="ink" disabled={!hydrated || busy}>
          {busy ? t.editors.sending : t.editors.submit}
        </Button>
        <Button disabled={busy} onClick={onCancel}>
          {t.trash.cancel}
        </Button>
      </div>
    </form>
  );
}

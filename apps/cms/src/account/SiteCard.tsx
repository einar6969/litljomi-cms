'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { cancelInvitationAction, inviteEditorAction, type InviteActionResult } from '@/app/(editor)/t/[tenant]/editor-actions';
import { t } from '@/i18n/is';
import { formatDayMonth } from '@/lib/icelandic-date';
import { Button } from '@/ui/Button';
import { Field, describedByOf } from '@/ui/Field';
import { HelpLink } from '@/ui/HelpLink';
import { Icon } from '@/ui/Icon';
import { Menu, MenuItem } from '@/ui/Menu';
import { Notice } from '@/ui/Notice';
import { SiteLink } from '@/ui/SiteLink';
import { TenantMark } from '@/ui/TenantMark';
import { useHydrated } from '@/ui/useHydrated';
import type { Editor, EditorList, Invitation } from './editors';
import { Face } from './Face';

export type SiteCardProps = {
  /** The tenant's slug, for the actions and the way to its start page. */
  tenant: string;
  name: string;
  /** The module's brand mark, if it has one (ui/TenantMark). */
  mark?: string;
  /** The website's address, null without a usable one. */
  url: string | null;
  /** The signed-in account's address: which editor is the reader. */
  you: string;
  /** Null when the list couldn't be read: the card says so, and the page works otherwise. */
  list: EditorList | null;
};

/** What an action did, said where the focus then is: under the header, or under the lists. */
type Said = { at: 'header' | 'lists'; tone: 'success' | 'error'; text: string };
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

/** Invitations that can't be accepted as they stand: what they need is sending again. */
const isStuck = ({ state }: Invitation): boolean => state === 'expired' || state === 'failed';

/**
 * The website's card on its account page (decisions 94 and 106). Its header is the site: its mark, its
 * name, which leads to the start page, its address, and „Bjóða ritstjóra“, which opens its field right
 * under the header. Then the editors by name and address, the reader first, and beside them the
 * invitations that wait, where there are any. „Senda aftur“ is in view on one that has expired or
 * wasn't sent, else in its menu with „Afturkalla boð“, which acts at once: the person can be invited
 * again. After an action the page is rendered again with what the server now holds.
 */
export function SiteCard({ tenant, name, mark, url, you, list }: SiteCardProps) {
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

  // A cancelled invitation's row goes when the page is rendered again, and the focus with it (its menu
  // gave it back to the row as it closed): it then goes to the header's button, or the form if it is open,
  // unless the reader has moved it elsewhere meanwhile.
  const leaving = useRef<string | null>(null);
  useEffect(() => {
    if (leaving.current === null || list?.invitations.some(({ id }) => id === leaving.current)) return;
    leaving.current = null;
    if (document.activeElement === document.body) (opener.current ?? field.current)?.focus();
  }, [list]);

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

  async function resend({ id, email }: Invitation) {
    const answer = await invite(email);
    if (answer === null) return;
    const refused = refusal(answer, email);
    setSaid({ at: 'lists', ...(refused === null ? { tone: 'success', text: withEmail(t.editors.sent, email) } : { tone: 'error', text: refused }) });
    // A button in view lost the focus as it was disabled, and goes once the invitation is sent: the focus stays in its row.
    document.getElementById(menuId(id))?.focus();
  }

  async function cancel({ id }: Invitation) {
    const answer = await run(() => cancelInvitationAction(tenant, id), { ok: false, code: 'error' } as const);
    if (answer === null) return;
    if (!answer.ok) setSaid({ at: 'lists', tone: 'error', text: t.editors.cancelFailed });
    else {
      setSaid({ at: 'header', tone: 'success', text: answer.result === 'cancelled' ? t.editors.cancelled : t.editors.alreadyAccepted });
      leaving.current = id;
    }
  }

  // Always in the page, so a screen reader hears a message when it arrives.
  const status = (at: Said['at']) => (
    <div role="status" className="acct-status">
      {said?.at === at ? <Notice tone={said.tone}>{said.text}</Notice> : null}
    </div>
  );

  return (
    <section className="card acct-site-card" aria-labelledby="acct-site">
      <div className="acct-site-h">
        <TenantMark name={name} mark={mark} className="acct-mark acct-mark-lg" />
        <div className="acct-site-t">
          <h2 id="acct-site">
            <Link href={`/t/${encodeURIComponent(tenant)}`}>{name}</Link>
          </h2>
          {url ? <SiteLink url={url} testId="account-site" /> : null}
        </div>
        {open || list === null ? null : (
          <Button
            ref={opener}
            variant="ink"
            onClick={() => {
              setSaid(null);
              toggle(true);
            }}
          >
            <Icon name="userPlus" />
            {t.editors.invite}
          </Button>
        )}
      </div>
      {open ? (
        <InviteForm
          inputRef={field}
          busy={busy}
          invite={invite}
          onSent={(email) => {
            setSaid({ at: 'header', tone: 'success', text: withEmail(t.editors.sent, email) });
            toggle(false);
          }}
          onCancel={() => toggle(false)}
        />
      ) : null}
      {status('header')}
      {list === null ? <Notice tone="error">{t.editors.loadFailed}</Notice> : <People list={list} you={you} disabled={!hydrated || busy} onResend={resend} onCancel={cancel} />}
      {status('lists')}
      {list === null ? null : (
        <p className="acct-guide">
          <HelpLink topic="editors" />
        </p>
      )}
    </section>
  );
}

const menuId = (invitation: string): string => `invitation-menu-${invitation}`;

type PeopleProps = {
  list: EditorList;
  you: string;
  disabled: boolean;
  onResend: (invitation: Invitation) => Promise<void>;
  onCancel: (invitation: Invitation) => Promise<void>;
};

/** Who edits the tenant, and the invitations beside them where there are any. The editors have the card's width without. */
function People({ list: { editors, invitations }, you, disabled, onResend, onCancel }: PeopleProps) {
  const isYou = ({ email }: Editor) => email === you.toLowerCase();
  if (invitations.length === 0 && editors.every(isYou)) {
    // Alone, or (an account marked as Litljómi's, which is not listed) with nobody to show.
    return (
      <div className="acct-person acct-only" data-testid="editors">
        {editors[0] ? <Face who="you" name={editors[0].name} /> : null}
        <div className="acct-person-t">
          {editors[0] ? <p className="acct-person-n">{t.editors.only}</p> : null}
          <p className="help">{t.editors.help}</p>
        </div>
      </div>
    );
  }
  const sorted = [...editors].sort((a, b) => Number(isYou(b)) - Number(isYou(a)));
  return (
    <div className="acct-lists">
      {sorted.length > 0 ? (
        <div>
          <h3 id="acct-editors">{t.editors.title}</h3>
          <ul className="acct-list" aria-labelledby="acct-editors" data-testid="editors">
            {sorted.map((editor) => (
              <li key={editor.id} className="acct-person">
                <Face who={isYou(editor) ? 'you' : 'other'} name={editor.name} />
                <div className="acct-person-t">
                  <p className="acct-person-n">
                    {editor.name ?? editor.email}
                    {isYou(editor) ? <span className="acct-none"> {t.home.youSuffix}</span> : null}
                  </p>
                  {editor.name === null ? null : <p className="help">{editor.email}</p>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {invitations.length > 0 ? (
        <div>
          <h3 id="acct-waiting">{t.editors.waiting}</h3>
          <ul className="acct-list" aria-labelledby="acct-waiting">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="acct-person" data-testid="invitation">
                <Face who="invite" />
                <div className="acct-person-t" id={`invitation-${invitation.id}`}>
                  <p className="acct-person-n">{invitation.email}</p>
                  <p className={`help acct-is-${invitation.state}`}>{standing(invitation)}</p>
                </div>
                {isStuck(invitation) ? (
                  <Button size="sm" disabled={disabled} aria-describedby={`invitation-${invitation.id}`} onClick={() => void onResend(invitation)}>
                    {t.editors.resend}
                  </Button>
                ) : null}
                <Menu label={withEmail(t.editors.more, invitation.email)} triggerProps={{ id: menuId(invitation.id) }}>
                  {isStuck(invitation) ? null : (
                    <MenuItem icon="mail" disabled={disabled} onSelect={() => void onResend(invitation)}>
                      {t.editors.resend}
                    </MenuItem>
                  )}
                  <MenuItem icon="close" disabled={disabled} onSelect={() => void onCancel(invitation)}>
                    {t.editors.cancel}
                  </MenuItem>
                </Menu>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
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

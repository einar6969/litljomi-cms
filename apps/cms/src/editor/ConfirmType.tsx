'use client';

import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { confirmTypeAction } from '@/app/(editor)/t/[tenant]/people-actions';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';

// „Allt er rétt“ (TM-04; decision 117.11): the button records that a type's content is right today. It calls
// `confirmTypeAction` and nothing else: no publish, no release, and the page is not read again, so what the
// page shows changes here.

const r = t.people.review;

function useConfirm(tenantSlug: string, userId: string, type: string, confirmed: () => void) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // Held besides, so that a second press before the next drawing asks nothing.
  const asked = useRef(false);
  const confirm = async () => {
    if (asked.current) return;
    asked.current = true;
    setBusy(true);
    setFailed(false);
    const said = await confirmTypeAction({ tenant: tenantSlug, userId, type }).catch(() => null);
    asked.current = false;
    setBusy(false);
    if (said?.ok) confirmed();
    else setFailed(true);
  };
  return { busy, failed, confirm };
}

function ConfirmButton({ label, busy, failed, confirm }: { label: string; busy: boolean; failed: boolean; confirm: () => void }) {
  return (
    <>
      {/* Not `disabled`: the button keeps the focus while the answer is on its way. */}
      <button type="button" className="btn btn-line btn-sm" aria-label={r.buttonFor.replace('{type}', () => label)} aria-disabled={busy || undefined} onClick={confirm}>
        {r.button}
      </button>
      {failed ? (
        <span className="review-failed" role="alert">
          {r.failed}
        </span>
      ) : null}
    </>
  );
}

/**
 * Under a list's heading: when the type was last known right, and the button, stale or not. Once confirmed it
 * says so where the button was, and takes the focus there.
 */
export function TypeReviewLine({ tenantSlug, userId, type, label, text }: { tenantSlug: string; userId: string; type: string; label: string; text: string }) {
  const [done, setDone] = useState(false);
  const { busy, failed, confirm } = useConfirm(tenantSlug, userId, type, () => setDone(true));
  const said = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (done) said.current?.focus();
  }, [done]);
  return (
    <div className="type-review">
      <Icon name="clock" />
      {/* There from the start, so that what it comes to say is announced. Not role="status": on a single page the
          form's save status is the page's one status region. */}
      <span ref={said} aria-live="polite" tabIndex={-1}>
        {done ? r.done : text}
      </span>
      {done ? null : <ConfirmButton label={label} busy={busy} failed={failed} confirm={() => void confirm()} />}
    </div>
  );
}

const Confirmed = createContext<{ done: ReadonlySet<string>; confirmed: (type: string) => void }>({ done: new Set(), confirmed: () => undefined });

/**
 * Around the start page: which types were confirmed here, and the announcement. It stands outside „Bíður þín“,
 * which goes when its last line does.
 */
export function Confirmations({ children }: { children: ReactNode }) {
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  return (
    <Confirmed.Provider value={{ done, confirmed: (type) => setDone((before) => new Set(before).add(type)) }}>
      {children}
      <p role="status" className="sr-only" data-testid="confirmed">
        {done.size > 0 ? <span key={done.size}>{r.done}</span> : null}
      </p>
    </Confirmed.Provider>
  );
}

/** Where the focus goes when a line leaves: the next line's first control, the one before, else the greeting. */
function focusBeside(line: HTMLElement) {
  const control = (el: Element | null) => el?.querySelector<HTMLElement>('a[href], button') ?? null;
  const target = control(line.nextElementSibling) ?? control(line.previousElementSibling) ?? document.querySelector<HTMLElement>('.home-greet');
  target?.focus();
}

/** A type gone stale, as a line of „Bíður þín“. It leaves the page once confirmed. */
export function StaleLine({ tenantSlug, userId, type, label, text, href }: { tenantSlug: string; userId: string; type: string; label: string; text: string; href: string }) {
  const { done, confirmed } = useContext(Confirmed);
  const line = useRef<HTMLLIElement>(null);
  const { busy, failed, confirm } = useConfirm(tenantSlug, userId, type, () => {
    // Before the line goes, while its neighbours can still be found from it.
    if (line.current) focusBeside(line.current);
    confirmed(type);
  });
  if (done.has(type)) return null;
  const id = `home-stale-${type}`;
  return (
    <li ref={line} className="home-line">
      <span className="home-line-i">
        <Icon name="clock" />
      </span>
      <span className="home-line-t" id={id}>
        <span className="home-line-title">{label}</span>
        <span className="home-line-meta">{text}</span>
      </span>
      <span className="home-acts">
        <Link href={href} className="btn btn-line btn-sm" prefetch={false} aria-describedby={id}>
          {r.look}
        </Link>
        <ConfirmButton label={label} busy={busy} failed={failed} confirm={() => void confirm()} />
      </span>
    </li>
  );
}

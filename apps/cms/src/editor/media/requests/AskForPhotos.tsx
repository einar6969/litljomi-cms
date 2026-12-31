'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { openPhotoRequestAction } from '@/app/(editor)/t/[tenant]/photo-actions';
import { t } from '@/i18n/is';
import { ASKED_MAX, LAST_DAY_DEFAULT, LAST_DAY_MAX, MIN_SIDE_MAX, photoRequestAddress, SHAPES, type Shape } from '@/lib/photo-request';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { describedByOf, Field } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { MadeLink } from '../../MadeLink';
import { dayFromNow, failureWords } from './words';

const p = t.photoRequests;

type Props = { tenantSlug: string; userId: string; variant?: 'ink' | 'secondary' };

/** „Biðja um myndir“: the button, and the dialog that makes a request and shows its link this once. */
export function AskForPhotos({ tenantSlug, userId, variant = 'secondary' }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const made = useRef(false);
  return (
    <>
      <Button ref={opener} variant={variant} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Icon name="link" />
        {p.ask}
      </Button>
      {open ? (
        <Dialog
          title={p.ask}
          icon={{ name: 'link' }}
          returnFocus={opener}
          testId="photo-request-dialog"
          onClosed={() => {
            setOpen(false);
            // Not before: reading the page again while the link stands there could lose it.
            if (made.current) router.refresh();
            made.current = false;
          }}
        >
          {(close, lock) => <Ask tenantSlug={tenantSlug} userId={userId} close={close} lock={lock} onMade={() => (made.current = true)} />}
        </Dialog>
      ) : null}
    </>
  );
}

/** A smallest side as typed: null where nothing is, undefined for what is no size. */
function sideOf(typed: string): number | null | undefined {
  if (typed.trim() === '') return null;
  const side = Number(typed);
  return Number.isInteger(side) && side >= 1 && side <= MIN_SIDE_MAX ? side : undefined;
}

function Ask({ tenantSlug, userId, close, lock, onMade }: { tenantSlug: string; userId: string; close: () => void; lock: (locked: boolean) => void; onMade: () => void }) {
  const id = useId();
  // The days as they are when the dialog opens.
  const [now] = useState(() => new Date());
  const [first, last] = [dayFromNow(0, now), dayFromNow(LAST_DAY_MAX, now)];
  const [asked, setAsked] = useState('');
  const [lastDay, setLastDay] = useState(() => dayFromNow(LAST_DAY_DEFAULT, now));
  const [shape, setShape] = useState<Shape | ''>('');
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const [minWidth, minHeight] = [sideOf(width), sideOf(height)];
  const wrong = {
    asked: asked.trim() === '' ? p.errors.asked : undefined,
    lastDay: lastDay < first || lastDay > last ? failureWords('last_day', now) : undefined,
    size: minWidth === undefined || minHeight === undefined ? p.errors.side : undefined,
  };
  const errors: Partial<typeof wrong> = tried ? wrong : {};

  const make = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setTried(true);
    setProblem(null);
    const at = wrong.asked ? `${id}-asked` : wrong.lastDay ? `${id}-day` : minWidth === undefined ? `${id}-width` : minHeight === undefined ? `${id}-height` : null;
    if (at !== null || minWidth === undefined || minHeight === undefined) return document.getElementById(at!)?.focus();
    setBusy(true);
    lock(true);
    const result = await openPhotoRequestAction({ tenant: tenantSlug, userId, asked: asked.trim(), lastDay, shape: shape || null, minWidth, minHeight }).catch(() => ({ ok: false, code: 'error' }) as const);
    lock(false);
    setBusy(false);
    if (!result.ok) return setProblem(failureWords(result.code, now));
    onMade();
    setAddress(photoRequestAddress(window.location.origin, result.key));
  };

  if (address !== null)
    return (
      <div className="dlg-ask">
        <MadeLink address={address} words={p} close={close} testId="photo-request-address">
          {p.once}
        </MadeLink>
      </div>
    );
  return (
    <form ref={form} className="dlg-ask" noValidate aria-busy={busy || undefined} onSubmit={(e) => void make(e)}>
      <p>{p.intro}</p>
      <Field label={p.asked} htmlFor={`${id}-asked`} error={errors.asked}>
        <textarea id={`${id}-asked`} rows={3} required maxLength={ASKED_MAX} placeholder={p.askedExample} value={asked} readOnly={busy} data-autofocus="pointer" aria-invalid={errors.asked ? true : undefined} aria-describedby={describedByOf(`${id}-asked`, { error: errors.asked })} onChange={(e) => setAsked(e.target.value)} />
      </Field>
      <div className="pho-two pho-stack">
        <Field label={p.lastDay} htmlFor={`${id}-day`} error={errors.lastDay}>
          <input id={`${id}-day`} type="date" required min={first} max={last} value={lastDay} readOnly={busy} aria-invalid={errors.lastDay ? true : undefined} aria-describedby={describedByOf(`${id}-day`, { error: errors.lastDay })} onChange={(e) => setLastDay(e.target.value)} />
        </Field>
        <Field label={p.shape} htmlFor={`${id}-shape`}>
          <select id={`${id}-shape`} value={shape} disabled={busy} onChange={(e) => setShape(e.target.value as Shape | '')}>
            <option value="">{p.shapes.any}</option>
            {SHAPES.map((value) => (
              <option key={value} value={value}>
                {p.shapes[value]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <fieldset className="fld" aria-describedby={describedByOf(`${id}-size`, { error: errors.size })}>
        <legend className="lab pho-legend">
          {p.smallest} <span className="pho-optional">{p.optional}</span>
        </legend>
        <div className="pho-two">
          {(
            [
              ['width', p.width, width, setWidth, minWidth],
              ['height', p.height, height, setHeight, minHeight],
            ] as const
          ).map(([side, label, value, set, parsed]) => (
            <Field key={side} label={label} htmlFor={`${id}-${side}`}>
              <input id={`${id}-${side}`} type="text" inputMode="numeric" autoComplete="off" maxLength={5} value={value} readOnly={busy} aria-invalid={tried && parsed === undefined ? true : undefined} onChange={(e) => set(e.target.value)} />
            </Field>
          ))}
        </div>
        {errors.size ? (
          <span id={`${id}-size-error`} role="alert" className="err">
            {errors.size}
          </span>
        ) : null}
      </fieldset>
      {problem ? (
        <Notice tone="error" role="alert">
          {problem}
        </Notice>
      ) : null}
      <div className="dlg-acts">
        <Button onClick={close} disabled={busy}>
          {t.publish.cancel}
        </Button>
        <Button type="submit" variant="ink" aria-disabled={busy || undefined}>
          {p.make}
        </Button>
      </div>
    </form>
  );
}

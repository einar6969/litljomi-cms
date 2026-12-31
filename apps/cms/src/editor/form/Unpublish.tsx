'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { fromSiteInput, toSiteInput } from '@/lib/icelandic-date';
import { Button } from '@/ui/Button';
import { describedByOf, Field, FieldGroup } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { aheadLine, aheadTime, scheduleWords, type Schedule } from '../publish/schedule';
import type { Scheduling } from '../publish/use-schedule';
import type { Publication } from '../publish/use-publication';
import { dayOfDateTime } from './date-distance';
import { useDateDistance } from './DateDistance';
import { UsesLine } from './EntryUses';

const s = t.publish.schedule;

/**
 * „Taka af vef“'s question, in its dialog (Einar, 2026-11-16: it asks first). „Hætta við“ takes the focus.
 * Where the tenant may set a time (decision 113.1) it also asks when: „Núna“, or „Síðar“ with a day and a
 * time, which is how it opens when a time waits already. `usesOf`: the entry whose references it counts
 * (ST-06), or null where the page doesn't show them. `usesKnown`: the page's card has some.
 *
 * `appears`: the publication that waits. An entry that is not on the site yet can then be given only a time to leave;
 * one that is loses that publication when it is taken off now, and the question says so.
 */
export function UnpublishQuestion({ publication, scheduling, appears = null, usesOf, usesKnown, blocked, close, lock }: { publication: Publication; scheduling: Scheduling; appears?: Schedule | null; usesOf: string | null; usesKnown: boolean; blocked: boolean; close: () => void; lock: (locked: boolean) => void }) {
  const questionId = useId();
  const { offered, waiting, busy } = scheduling;
  const { published } = publication;
  const follows = !published && appears !== null;
  const [later, setLater] = useState(offered && (follows || !!waiting));
  const [at, setAt] = useState<string | undefined>(waiting?.at);
  const [error, setError] = useState<string | null>(null);
  // As the inline question did: it closes once the entry is no longer published.
  useEffect(() => {
    if (!published && !follows) close();
  }, [published, follows, close]);
  const setTime = async () => {
    if (busy) return;
    if (at === undefined) return setError(s.empty);
    lock(true);
    const refused = await scheduling.set(at);
    lock(false);
    if (refused === null) close();
    else setError(typeof refused === 'string' ? refused : s.failed);
  };
  return (
    <div className="dlg-ask" role="group" aria-labelledby={questionId}>
      <p id={questionId} suppressHydrationWarning>
        {published ? t.publish.unpublishConfirm : s.whenLeaves}
        {published && appears && !later ? ` ${s.publish.endsToo.replace('{when}', aheadTime(appears.at, new Date()))}` : null}
      </p>
      {usesOf === null ? null : <UsesLine entryId={usesOf} known={usesKnown} />}
      {offered ? (
        <>
          {published ? (
            <When
              later={later}
              onLater={(next) => {
                setLater(next);
                setError(null);
              }}
            />
          ) : null}
          {later ? (
            <TimeField
              value={at}
              onChange={(next) => {
                setAt(next);
                setError(null);
              }}
              help={s.help}
              error={error}
            />
          ) : null}
        </>
      ) : null}
      <div className="dlg-acts">
        <Button onClick={close} disabled={busy} data-autofocus="">
          {t.publish.cancel}
        </Button>
        {later ? (
          <Button variant="ink" aria-disabled={busy || undefined} aria-busy={busy || undefined} disabled={blocked} onClick={() => void setTime()}>
            {s.set}
          </Button>
        ) : (
          <Button
            variant="danger"
            disabled={blocked || publication.publishing}
            onClick={() => {
              void publication.unpublishNow();
              close();
            }}
          >
            {t.publish.unpublishConfirmButton}
          </Button>
        )}
      </div>
    </div>
  );
}

function When({ later, onLater }: { later: boolean; onLater: (later: boolean) => void }) {
  const id = useId();
  return (
    <FieldGroup id={id} label={s.when}>
      <div className="seg">
        {[false, true].map((value) => {
          const words = value ? s.later : s.now;
          return (
            <label key={words}>
              <input type="radio" name={id} checked={later === value} onChange={() => onLater(value)} />
              <span className="seg-text" data-text={words}>
                {words}
              </span>
            </label>
          );
        })}
      </div>
    </FieldGroup>
  );
}

/** The day and the time on the site's clock, as an entry's own date field takes them (WR-07, WR-08). */
export function TimeField({ value, onChange, help: words, error }: { value: string | undefined; onChange: (value: string | undefined) => void; help: string; error: string | null }) {
  const id = useId();
  const far = useDateDistance(dayOfDateTime(value));
  const help = (
    <>
      {far}
      <span>{words}</span>
    </>
  );
  return (
    <Field label={s.at} htmlFor={id} required help={help} error={error}>
      <input
        type="datetime-local"
        id={id}
        required
        value={value === undefined ? '' : toSiteInput(new Date(value))}
        aria-invalid={error !== null}
        aria-describedby={describedByOf(id, { help, error })}
        onChange={(e) => onChange(fromSiteInput(e.target.value))}
      />
    </Field>
  );
}

/**
 * That a time waits: for the entry to leave the site, at its site line and in an introduction's frame („Fer
 * af vef 5. jan. kl. 10:00“), and for it to appear, at its draft's line („Birtist 5. jan. kl. 10:00“), with the ways to change it and to cancel it. Cancelling asks nothing: it takes
 * nothing away, and the time can be set again. It is always there, empty while nothing waits, so that the focus
 * has somewhere to be once its button is gone. What was just done is read out by `ScheduleSaid`.
 * `under`: under the bar over the form, where the site line is only in „Birting“ (entry.css says at which widths).
 */
export function ScheduleLine({ scheduling, blocked, onChange, under = false }: { scheduling: Scheduling; blocked: boolean; /** Opens the question, from the button pressed. */ onChange: (from: HTMLElement) => void; under?: boolean }) {
  const { action, waiting, offered, busy, problem } = scheduling;
  const words = scheduleWords[action];
  const line = useRef<HTMLDivElement>(null);
  const cancel = async () => {
    if (busy) return;
    await scheduling.cancel();
    // Only when the button is gone from under the focus.
    requestAnimationFrame(() => {
      if (document.activeElement === null || document.activeElement === document.body) line.current?.focus();
    });
  };
  return (
    <div ref={line} className="pub-when" tabIndex={-1} data-place={under ? 'under' : undefined} data-testid={`schedule-line${action === 'publish' ? '-publish' : ''}${under ? '-under' : ''}`} data-empty={waiting === null && problem === null ? '' : undefined}>
      {waiting === undefined ? <p className="pub-x">{words.notRead}</p> : null}
      {waiting ? (
        <>
          <p className="pub-when-t" suppressHydrationWarning>
            {under ? <Icon name="eyeOff" /> : null}
            {aheadLine(action, waiting.at, new Date())}
          </p>
          <span className="pub-share">
            {offered ? (
              <Button variant="quiet" size="sm" aria-haspopup="dialog" disabled={blocked || busy} onClick={(e) => onChange(e.currentTarget)}>
                {s.change}
              </Button>
            ) : null}
            <Button variant="quiet" size="sm" aria-disabled={busy || undefined} aria-label={words.cancelNamed.replace('{when}', aheadTime(waiting.at, new Date()))} onClick={() => void cancel()} suppressHydrationWarning>
              {s.cancel}
            </Button>
          </span>
        </>
      ) : null}
      {problem ? (
        <Notice tone="error" role="alert">
          {problem}
        </Notice>
      ) : null}
    </div>
  );
}

/** What was just set or cancelled, for a screen reader. On the page and not in the line, which some widths hide. */
export function ScheduleSaid({ said }: { said: string }) {
  return (
    <span className="sr-only" aria-live="polite" data-testid="schedule-said">
      {said}
    </span>
  );
}

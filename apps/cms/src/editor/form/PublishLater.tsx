'use client';

import { useId, useState } from 'react';
import type { PublishAsk } from '@/app/(editor)/t/[tenant]/publish-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';
import { Places } from '../publish/AskFirst';
import { aheadLine, aheadTime, type Schedule } from '../publish/schedule';
import type { Scheduling } from '../publish/use-schedule';
import { TimeField } from './Unpublish';

const s = t.publish.schedule;
const p = s.publish;

/**
 * „Birta síðar“, in its dialog (decision 113.1): the day and the time, and what follows from it, said before it is
 * set. What a publish asks first (a placeholder, what came with a copy) is asked here, for nobody may be looking
 * when the time comes: the same button then sets it all the same.
 */
export function PublishLaterQuestion({ scheduling, blocked, close, lock }: { scheduling: Scheduling; blocked: boolean; close: () => void; lock: (locked: boolean) => void }) {
  const bodyId = useId();
  const { waiting, busy } = scheduling;
  const [at, setAt] = useState<string | undefined>(waiting?.at);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<PublishAsk | null>(null);
  const set = async () => {
    if (busy) return;
    if (at === undefined) return setError(s.empty);
    lock(true);
    const answer = await scheduling.set(at, asked?.version);
    lock(false);
    if (answer === null) close();
    else if (typeof answer === 'string') setError(answer);
    else setAsked(answer);
  };
  return (
    <div className="dlg-ask" role="group" aria-labelledby={bodyId}>
      <p id={bodyId}>{p.body}</p>
      <TimeField
        value={at}
        onChange={(next) => {
          setAt(next);
          setError(null);
        }}
        help={p.help}
        error={error}
      />
      {asked ? (
        <Notice as="div" tone="warning" role="alert">
          {asked.placeholder ? <Places asked={asked.placeholder} one={t.publish.placeholder.bodyOne} many={t.publish.placeholder.bodyMany} /> : null}
          {asked.copied ? <Places asked={asked.copied} one={t.publish.copied.bodyOne} many={t.publish.copied.bodyMany} /> : null}
        </Notice>
      ) : null}
      <div className="dlg-acts">
        <Button onClick={close} disabled={busy} data-autofocus="">
          {t.publish.cancel}
        </Button>
        <Button variant="primary" aria-disabled={busy || undefined} aria-busy={busy || undefined} disabled={blocked} onClick={() => void set()}>
          {asked ? p.setAnyway : s.set}
        </Button>
      </div>
    </div>
  );
}

/** Over a form nothing can be changed in: why, until when, and the way out of it. `leaves`: the withdrawal that goes with it. */
export function LockedNotice({ scheduling, leaves }: { scheduling: Scheduling; leaves: Schedule | null }) {
  const { waiting, busy, problem } = scheduling;
  const now = new Date();
  return (
    <Notice as="div" tone="info" role="note" data-testid="locked">
      <strong suppressHydrationWarning>{waiting ? aheadLine('publish', waiting.at, now) : p.appearing}</strong>
      <p suppressHydrationWarning>
        {p.locked}
        {waiting ? ` ${p.lockedHow}` : null}
        {waiting && leaves ? ` ${p.cancelBoth.replace('{when}', aheadTime(leaves.at, now))}` : null}
      </p>
      {problem ? <p className="err">{problem}</p> : null}
      {waiting ? (
        <div className="note-acts">
          <Button size="sm" aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => (busy ? undefined : void scheduling.cancel())}>
            {p.cancel}
          </Button>
        </div>
      ) : null}
    </Notice>
  );
}

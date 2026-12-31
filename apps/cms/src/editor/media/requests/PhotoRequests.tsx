'use client';

import { useRouter } from 'next/navigation';
import { useLayoutEffect, useRef, useState } from 'react';
import { closePhotoRequestAction } from '@/app/(editor)/t/[tenant]/photo-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import type { PhotoRequest, WaitingPhoto } from '../../photo-requests';
import { PhotoTray } from './PhotoTray';
import { asksFor, dayName, failureWords } from './words';

const p = t.photoRequests;

type Who = { tenantSlug: string; userId: string };
/** `photos`: null where they could not be read. */
export type ListedRequest = { request: PhotoRequest; photos: readonly WaitingPhoto[] | null };

/** „Myndabeiðnir“: a card for each request, with the photos that wait in it. `now`: when the page was drawn, for the days' years. */
export function PhotoRequests({ tenantSlug, userId, listed, now }: Who & { listed: readonly ListedRequest[]; now: string }) {
  return listed.map(({ request, photos }) => <Request key={request.id} tenantSlug={tenantSlug} userId={userId} request={request} photos={photos} now={new Date(now)} />);
}

function Request({ tenantSlug, userId, request, photos, now }: Who & ListedRequest & { now: Date }) {
  const router = useRouter();
  const [closed, setClosed] = useState(false);
  const [asking, setAsking] = useState(false);
  const closer = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const didClose = useRef(false);
  // Closed with nothing waiting, it is not in the list when the page is read again: the focus goes to the page's heading.
  useLayoutEffect(() => {
    const title = heading.current;
    return () => {
      if (!didClose.current || document.activeElement !== title) return;
      const page = document.querySelector<HTMLElement>('main h1');
      page?.setAttribute('tabindex', '-1');
      page?.focus();
    };
  }, []);
  const id = `request-${request.id}`;
  const open = request.open && !closed;
  return (
    <section className="home-card pho-request" aria-labelledby={id} data-testid="photo-request" data-open={open || undefined}>
      <div className="pho-request-h">
        <div className="pho-request-t">
          <h2 id={id} ref={heading} tabIndex={-1}>
            {request.asked}
          </h2>
          <p className="pho-facts">
            <StatusBadge tone={open ? 'neutral' : 'hollow'}>{open ? p.openUntil.replace('{day}', dayName(request.last_day, now)) : p.closed}</StatusBadge>
            {asksFor(request).map((line) => (
              <span key={line}>{line}</span>
            ))}
          </p>
        </div>
        {open ? (
          <Button ref={closer} size="sm" aria-haspopup="dialog" aria-describedby={id} onClick={() => setAsking(true)}>
            {p.close}
          </Button>
        ) : null}
      </div>
      {open && request.places_left === 0 ? <p className="pho-note">{p.full}</p> : null}
      {/* An open one's day comes 30 days after it ends, which is not yet known. */}
      {photos === null ? <Notice tone="error">{p.notShownAll}</Notice> : <PhotoTray tenantSlug={tenantSlug} userId={userId} asked={request} photos={photos} deletedOn={request.open ? null : dayName(request.deleted_on, now)} />}
      {asking ? (
        <Dialog
          title={p.close}
          icon={{ name: 'link' }}
          returnFocus={closer}
          testId="close-request-dialog"
          describedBy={`${id}-question`}
          onClosed={() => {
            setAsking(false);
            if (!didClose.current) return;
            // The button that asked goes.
            heading.current?.focus();
            setClosed(true);
            router.refresh();
          }}
        >
          {(close, lock) => <CloseQuestion id={`${id}-question`} close={close} lock={lock} run={() => closePhotoRequestAction({ tenant: tenantSlug, userId, requestId: request.id }).catch(() => ({ ok: false, code: 'error' }) as const)} done={() => (didClose.current = true)} />}
        </Dialog>
      ) : null}
    </section>
  );
}

function CloseQuestion({ id, close, lock, run, done }: { id: string; close: () => void; lock: (locked: boolean) => void; run: () => ReturnType<typeof closePhotoRequestAction>; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setProblem(null);
    lock(true);
    const result = await run();
    lock(false);
    setBusy(false);
    if (!result.ok) return setProblem(failureWords(result.code, new Date()));
    done();
    close();
  };
  return (
    <div className="dlg-ask">
      <p id={id}>{p.closeQuestion}</p>
      {problem ? (
        <Notice tone="error" role="alert">
          {problem}
        </Notice>
      ) : null}
      <div className="dlg-acts">
        <Button disabled={busy} onClick={close} data-autofocus="">
          {t.publish.cancel}
        </Button>
        <Button variant="danger" disabled={busy} onClick={() => void go()}>
          {p.close}
        </Button>
      </div>
    </div>
  );
}

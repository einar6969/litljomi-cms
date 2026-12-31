'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { declinePhotoAction, photoAddressesAction, takePhotoAction } from '@/app/(editor)/t/[tenant]/photo-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { counted } from '../../overview';
import type { WaitingPhoto } from '../../photo-requests';
import { NO_ADDRESSES, TrayAddresses, type Address } from './tray-addresses';
import { asksFor, differsFrom, failureWords, type Asked, type FailureCode } from './words';

const p = t.photoRequests;
const nameOf = (photo: WaitingPhoto) => photo.file_name ?? p.unnamed;

/** What became of the photo that left the tray last. */
type Left = { what: 'taken' | 'declined' | 'goneSince'; photo: WaitingPhoto };

/**
 * The photos of a request that wait (MD-10; decision 120). The browser draws each from an address that the server signs for
 * five minutes, as it comes into view: nothing of ours has decoded it. One that is taken or declined leaves the tray, and
 * the line over it says what became of it. `deletedOn`: the day what waits is deleted, where it is known.
 */
export function PhotoTray({ tenantSlug, userId, asked, photos, deletedOn }: { tenantSlug: string; userId: string; asked: Asked; photos: readonly WaitingPhoto[]; deletedOn: string | null }) {
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [last, setLast] = useState<Left | null>(null);
  const [view, setView] = useState(NO_ADDRESSES);
  const [addresses] = useState(() => new TrayAddresses((placeIds) => photoAddressesAction({ tenant: tenantSlug, userId, placeIds }), setView));
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const waiting = photos.filter((photo) => !settled.has(photo.id));

  const leave = (what: Left['what'], photo: WaitingPhoto) => {
    // The buttons go with the photo. An editor who has moved on is left where they are.
    const card = list.current?.querySelector(`[data-photo="${photo.id}"]`);
    const at = document.activeElement;
    if (card && (at === null || at === document.body || card.contains(at))) ((card.nextElementSibling ?? card.previousElementSibling ?? heading.current) as HTMLElement | null)?.focus();
    setSettled((before) => new Set(before).add(photo.id));
    setLast({ what, photo });
  };

  return (
    <>
      <h3 ref={heading} tabIndex={-1} className="pho-count" data-testid="tray-count">
        {waiting.length > 0 ? counted(waiting.length, p.tray) : p.none}
      </h3>
      {deletedOn !== null && waiting.length > 0 ? <p className="pho-note">{p.deletedOn.replace('{day}', deletedOn)}</p> : null}
      <p role="status" className="pho-last">
        {last ? (
          <span key={last.photo.id}>
            {p[last.what].replace('{name}', () => nameOf(last.photo))}
            {last.what === 'taken' ? (
              <>
                {' · '}
                <Link className="lnk" href={`/t/${encodeURIComponent(tenantSlug)}/assets?file=${last.photo.id}`} prefetch={false} aria-label={`${p.seeFile}: ${nameOf(last.photo)}`}>
                  {p.seeFile}
                </Link>
              </>
            ) : null}
          </span>
        ) : null}
      </p>
      {view.failure ? (
        <Notice as="div" tone="error" role="alert">
          <p>
            {p.notShownAll} {view.failure === 'auth' || view.failure === 'off' ? failureWords(view.failure, new Date()) : null}
          </p>
          <div className="note-acts">
            <Button
              size="sm"
              onClick={() => {
                // The notice goes, and the button with it.
                heading.current?.focus();
                addresses.again();
              }}
            >
              {p.retry}
            </Button>
          </div>
        </Notice>
      ) : null}
      {waiting.length > 0 ? (
        <ul ref={list} className="pho-tray">
          {waiting.map((photo) => (
            <Photo key={photo.id} tenantSlug={tenantSlug} userId={userId} asked={asked} photo={photo} address={view.addresses.get(photo.id)} without={view.without.has(photo.id)} ask={() => addresses.ask(photo.id)} leave={(what) => leave(what, photo)} />
          ))}
        </ul>
      ) : null}
    </>
  );
}

type Size = { width: number; height: number };

function Photo({ tenantSlug, userId, asked, photo, address, without, ask, leave }: { tenantSlug: string; userId: string; asked: Asked; photo: WaitingPhoto; address: Address | undefined; without: boolean; ask: () => void; leave: (what: Left['what']) => void }) {
  const id = useId();
  const [size, setSize] = useState<Size | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const decliner = useRef<HTMLButtonElement>(null);
  const outcome = useRef<Left['what'] | null>(null);
  const name = nameOf(photo);

  const act = async <R extends { ok: true } | { ok: false; code: FailureCode }>(action: (input: { tenant: string; userId: string; placeId: string }) => Promise<R>, done: (result: Extract<R, { ok: true }>) => Left['what']) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const result = await action({ tenant: tenantSlug, userId, placeId: photo.id }).catch(() => ({ ok: false, code: 'error' }) as const);
    setBusy(false);
    if (result.ok) leave(done(result as Extract<R, { ok: true }>));
    else if (result.code === 'gone') leave('goneSince');
    else setProblem(failureWords(result.code, new Date()));
  };

  const differs = size && asksFor(asked).length > 0 ? differsFrom(asked, size) : [];
  return (
    <li className="pho-card" data-photo={photo.id} data-testid="waiting-photo" tabIndex={-1} aria-labelledby={`${id}-name`} aria-busy={busy || undefined}>
      <Picture address={address} without={without} ask={ask} onSize={setSize} />
      <p id={`${id}-name`} className="lib-name" title={name}>
        {name}
      </p>
      <p className="pho-from">{p.from.replace('{name}', () => photo.sender_name)}</p>
      <p className="lib-meta">{size ? p.pixels.replace('{width}', String(size.width)).replace('{height}', String(size.height)) : '\u00a0'}</p>
      {differs.map((line) => (
        <p key={line} className="fnote">
          <Icon name="warning" />
          <span>{line}</span>
        </p>
      ))}
      {photo.being_taken && !busy && !problem ? <p className="pho-from">{p.beingTaken}</p> : null}
      {problem ? (
        <p className="err" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="pho-acts">
        <Button size="sm" aria-disabled={busy || undefined} aria-label={`${p.take}: ${name}`} onClick={() => void act(takePhotoAction, () => 'taken')}>
          {busy ? p.taking : p.take}
        </Button>
        <Button ref={decliner} size="sm" variant="quiet" aria-disabled={busy || undefined} aria-label={`${p.decline}: ${name}`} aria-haspopup="dialog" onClick={() => (busy ? undefined : setDeclining(true))}>
          {p.decline}
        </Button>
      </div>
      {declining ? (
        <Dialog
          title={p.declineTitle}
          icon={{ name: 'trash', danger: true }}
          returnFocus={decliner}
          testId="decline-dialog"
          describedBy={`${id}-question`}
          onClosed={() => {
            setDeclining(false);
            // Only now, when the focus is back in the page and can go on to the next photo.
            if (outcome.current) leave(outcome.current);
          }}
        >
          {(close, lock) => (
            <DeclineQuestion
              id={`${id}-question`}
              name={name}
              close={close}
              lock={lock}
              run={() => declinePhotoAction({ tenant: tenantSlug, userId, placeId: photo.id }).catch(() => ({ ok: false, code: 'error' }) as const)}
              done={(taken) => (outcome.current = taken === null ? 'goneSince' : taken ? 'taken' : 'declined')}
            />
          )}
        </Dialog>
      ) : null}
    </li>
  );
}

/** What can't be taken back asks first. A refusal is said inside. `done`: whether it turned out to be in the library already; null when it waits no more. */
function DeclineQuestion({ id, name, close, lock, run, done }: { id: string; name: string; close: () => void; lock: (locked: boolean) => void; run: () => ReturnType<typeof declinePhotoAction>; done: (taken: boolean | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setProblem(null);
    lock(true);
    const result = await run();
    lock(false);
    setBusy(false);
    if (!result.ok && result.code !== 'gone') return setProblem(failureWords(result.code, new Date()));
    done(result.ok ? result.taken : null);
    close();
  };
  return (
    <div className="dlg-ask">
      <p id={id} className="pho-question">
        {p.declineQuestion.replace('{name}', () => name)}
      </p>
      {problem ? (
        <Notice tone="error" role="alert">
          {problem}
        </Notice>
      ) : null}
      <div className="dlg-acts">
        <Button disabled={busy} onClick={close} data-autofocus="">
          {t.publish.cancel}
        </Button>
        <Button variant="irreversible" disabled={busy} onClick={() => void go()}>
          {p.declineConfirm}
        </Button>
      </div>
    </div>
  );
}

/** How far from the window's edge a picture is asked for. */
const NEAR = '300px';

/**
 * The picture, whole, in a box that keeps its size. Its address is asked for as it nears the window; one that could not be
 * loaded gets another, since the first may have run out, and then says that it can't be shown.
 */
function Picture({ address, without, ask, onSize }: { address: Address | undefined; without: boolean; ask: () => void; onSize: (size: Size) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const asking = useRef(ask);
  asking.current = ask;
  const [failures, setFailures] = useState(0);
  /** The address that could not be loaded: nothing is drawn from it again. */
  const [spent, setSpent] = useState<number | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') return asking.current();
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        near.disconnect();
        asking.current();
      },
      { rootMargin: NEAR },
    );
    near.observe(box.current!);
    return () => near.disconnect();
  }, []);
  const failed = without || failures > 1;
  return (
    <div ref={box} className="lib-thumb pho-picture">
      {failed ? (
        <span className="pho-lost">
          {p.notShown}
          <button
            type="button"
            className="lnk"
            onClick={() => {
              box.current?.closest('li')?.focus();
              setFailures(0);
              ask();
            }}
          >
            {p.retry}
          </button>
        </span>
      ) : address && address.nth !== spent ? (
        // A plain `img`: the address is for this browser alone, and the server must not fetch it.
        <img
          key={address.nth}
          src={address.url}
          alt=""
          loading="lazy"
          decoding="async"
          data-shown={shown || undefined}
          onLoad={(e) => {
            const { naturalWidth: width, naturalHeight: height } = e.currentTarget;
            setShown(true);
            setFailures(0);
            onSize({ width, height });
          }}
          onError={() => {
            setSpent(address.nth);
            setFailures((n) => n + 1);
            if (failures === 0) ask();
          }}
        />
      ) : null}
    </div>
  );
}

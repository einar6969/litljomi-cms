'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { LARGE_CARD, type ShareCard } from '@/editor/share-card';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Notice';
import { previewRefusal } from '../publish/status';

type Answer = { status: number; body: unknown };

/** POST /api/share-card from the editor's own origin, with the session cookies. */
async function requestShareCard(entryId: string): Promise<Answer> {
  const res = await fetch('/api/share-card', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entryId }),
    credentials: 'same-origin',
    cache: 'no-store',
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const s = t.shareCard;

function refusal({ status, body }: Answer, labels: Readonly<Record<string, string>>): string {
  const { error, fields } = (body ?? {}) as { error?: unknown; fields?: unknown };
  if (status === 401) return t.editor.signedOut;
  if (status === 422 && error === 'draft_invalid') return previewRefusal(Array.isArray(fields) ? fields.filter((f): f is string => typeof f === 'string') : [], labels);
  if (status === 409 && (error === 'preview_unavailable' || error === 'site_required')) return t.preview.unavailable;
  if (status === 409 && error === 'feature_off') return s.off;
  return s.failed;
}

type State = { step: 'reading' } | { step: 'failed'; message: string } | { step: 'read'; card: ShareCard };

function Card({ card, ownPage }: { card: ShareCard; ownPage: boolean }) {
  const { picture, search } = card;
  const small = picture.state === 'ok' && (picture.width < LARGE_CARD.width || picture.height < LARGE_CARD.height);
  return (
    <>
      {ownPage ? null : <Notice>{s.sharedPage}</Notice>}
      <section className="share-part" aria-labelledby="share-shared">
        <h3 id="share-shared">{s.sharedHeading}</h3>
        <div className="share-card">
          {picture.state === 'ok' ? (
            // A data address of the server's own drawing: nothing for next/image to optimise, so a plain img.
            <img className="share-picture" src={picture.src} alt={s.pictureAlt} width={picture.width} height={picture.height} />
          ) : null}
          <div className="share-words">
            <span className="share-site">{card.siteName}</span>
            <span className="share-title">{card.title ?? s.untitled}</span>
            {card.description ? <span className="share-description">{card.description}</span> : null}
          </div>
        </div>
        {picture.state === 'none' ? <Notice tone="warning">{s.noPicture}</Notice> : null}
        {picture.state === 'unread' ? <Notice tone="warning">{s.pictureUnread}</Notice> : null}
        {small ? <Notice tone="warning">{s.smallPicture.replace('{w}', String(picture.width)).replace('{h}', String(picture.height))}</Notice> : null}
        {card.description ? null : <Notice tone="warning">{s.noDescription}</Notice>}
      </section>
      <section className="share-part" aria-labelledby="share-search">
        <h3 id="share-search">{s.searchHeading}</h3>
        <div className="share-result">
          <span className="share-address">{search.address}</span>
          <span className="share-title">{search.title ?? s.untitled}</span>
          {search.description ? <span className="share-description">{search.description}</span> : null}
        </div>
        {/* Said once where neither has one. */}
        {!search.description && card.description ? <Notice tone="warning">{s.noSearchDescription}</Notice> : null}
      </section>
      <p className="help">{s.inexact}</p>
    </>
  );
}

/**
 * „Svona birtist færslan“ (ST-01; architecture §7.5): how a link to the entry's page will look when it is shared, and
 * as a search result, read by the server from the site's own preview of the draft. What is on the screen is saved
 * first, and it never claims to be exact.
 */
export function ShareCardDialog({ entryId, save, ownPage, fieldLabels = {}, onClosed, returnFocus, request = requestShareCard }: {
  entryId: string;
  /** Saves what is on the screen; false when it could not. */
  save: () => Promise<boolean>;
  /** False for an entry the site shows only on a page it shares: the card is then that page's, and says so. */
  ownPage: boolean;
  fieldLabels?: Readonly<Record<string, string>>;
  onClosed: () => void;
  returnFocus?: RefObject<HTMLElement | null>;
  request?: (entryId: string) => Promise<Answer>;
}) {
  const [state, setState] = useState<State>({ step: 'reading' });
  // The newest reading is the one shown.
  const latest = useRef(0);
  const read = useCallback(async () => {
    const mine = ++latest.current;
    const show = (next: State) => mine === latest.current && setState(next);
    show({ step: 'reading' });
    if (!(await save().catch(() => false))) return show({ step: 'failed', message: t.preview.unsaved });
    const answer = await request(entryId).catch(() => ({ status: 0, body: null }));
    const card = (answer.body as { card?: ShareCard | null } | null)?.card;
    show(answer.status === 200 && card ? { step: 'read', card } : { step: 'failed', message: refusal(answer, fieldLabels) });
    // Once as it opens, and when asked again: a form that draws again meanwhile reads nothing.
  }, [entryId]);
  useEffect(() => {
    void read();
    return () => {
      latest.current += 1;
    };
  }, [read]);

  return (
    <Dialog title={s.title} sub={s.sub} shape="panel" onClosed={onClosed} returnFocus={returnFocus} className="dlg-share" testId="share-card">
      {() => (
        <div className="share-body" aria-busy={state.step === 'reading'}>
          {state.step === 'reading' ? (
            <p className="share-reading" role="status">
              <span className="spin" aria-hidden="true" />
              {s.loading}
            </p>
          ) : state.step === 'failed' ? (
            <>
              <Notice tone="error" role="alert">
                {state.message}
              </Notice>
              <Button variant="secondary" onClick={() => void read()}>
                {t.people.retry}
              </Button>
            </>
          ) : (
            <Card card={state.card} ownPage={ownPage} />
          )}
        </div>
      )}
    </Dialog>
  );
}

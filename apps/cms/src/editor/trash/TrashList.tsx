'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  purgeAssetsAction,
  purgeEntryAction,
  restoreAssetsAction,
  restoreEntryAction,
  type PurgeResult,
  type TrashUse,
} from '@/app/(editor)/t/[tenant]/trash-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { FileThumb } from '../media/LibraryFiles';
import { UsesList } from './UsesList';

/** One item in the trash as the page lists it; every text is written on the server. */
export type TrashRow = {
  kind: 'entry' | 'asset';
  id: string;
  /** The entry's type label, or "Mynd" / "Skjal". */
  kindLabel: string;
  /** For a file: its kind, for its thumbnail. */
  fileKind: 'image' | 'document' | null;
  /** The entry's title or the file's name; null when the entry has none. */
  title: string | null;
  /** "Eytt fyrir 3 dögum af þér". */
  deleted: string;
  /** "Eyðist sjálfkrafa eftir 27 daga". */
  purge: string;
  /** A file's signed thumbnail, or null. */
  thumbUrl: string | null;
};

export type TrashActions = {
  restoreEntry: typeof restoreEntryAction;
  restoreAssets: typeof restoreAssetsAction;
  purgeEntry: typeof purgeEntryAction;
  purgeAssets: typeof purgeAssetsAction;
};

const ACTIONS: TrashActions = { restoreEntry: restoreEntryAction, restoreAssets: restoreAssetsAction, purgeEntry: purgeEntryAction, purgeAssets: purgeAssetsAction };

type RowState =
  | { step: 'idle' | 'busy' }
  | { step: 'restored'; href: string }
  | { step: 'purged' }
  | { step: 'refused'; message: string; uses?: TrashUse[] };

/** The purge dialog: the question, the request on its way, or the refusal with where the item is used. */
type AskState = { step: 'asking' | 'busy' } | { step: 'refused'; message: string; uses?: TrashUse[] };

const p = t.trash.page;

/** The editor's words for a purge the database refused (or an item already gone). */
function purgeRefusal(kind: TrashRow['kind'], result: Exclude<PurgeResult, 'deleted'>, uses: TrashUse[]): RowState {
  switch (result) {
    case 'in_use':
      return { step: 'refused', message: kind === 'entry' ? p.entryInUse : p.fileInUse, uses };
    case 'still_public':
      return { step: 'refused', message: p.stillPublic };
    case 'in_flight':
      return { step: 'refused', message: p.inFlight };
    case 'not_found':
    case 'not_trashed':
      return { step: 'refused', message: p.gone };
    default:
      return { step: 'refused', message: t.trash.failed };
  }
}

const failure = (code: string): RowState => ({ step: 'refused', message: code === 'auth' ? t.editor.signedOut : t.trash.failed });

/**
 * The trash's items, newest first (H2, docs-1.0:docs/plans/2026-12-03-trash.md section 7): each with its type,
 * title, when and by whom it was deleted and the days left, „Endurheimta" and „Eyða endanlega".
 * Restoring acts at once (it can be undone by deleting again) and says so in the row, with a link to
 * the restored page. „Eyða endanlega" asks in a dialog (ui/Dialog), which stays open, locked, while
 * the request runs; a refusal is said in the same dialog: where the item is used (with links), still
 * on the site in an older version, or being taken off the site (Phase C, Gluggar 3). An item deleted
 * for good says so in its row.
 */
export function TrashList({ tenantSlug, rows, actions = ACTIONS }: { tenantSlug: string; rows: TrashRow[]; actions?: TrashActions }) {
  return (
    <ul className="card trash-list" data-testid="trash-list">
      {rows.map((row) => (
        <TrashItem key={row.id} tenantSlug={tenantSlug} row={row} actions={actions} />
      ))}
    </ul>
  );
}

function TrashItem({ tenantSlug, row, actions }: { tenantSlug: string; row: TrashRow; actions: TrashActions }) {
  const [state, setState] = useState<RowState>({ step: 'idle' });
  const [ask, setAsk] = useState<AskState | null>(null);
  const purgeButton = useRef<HTMLButtonElement>(null);
  const refusalClose = useRef<HTMLButtonElement>(null);
  // The question's buttons give way to the refusal: its „Loka“ takes the focus, as „Hætta við“ had it.
  const refused = ask?.step === 'refused';
  useEffect(() => {
    if (refused) refusalClose.current?.focus();
  }, [refused]);

  const restore = async () => {
    setState({ step: 'busy' });
    try {
      if (row.kind === 'entry') {
        const answer = await actions.restoreEntry(row.id);
        if (answer.ok) return setState({ step: 'restored', href: answer.href });
        if (answer.code === 'slug_taken') return setState({ step: 'refused', message: t.trash.entry.slugTaken });
        if (answer.code === 'singleton_taken') return setState({ step: 'refused', message: t.trash.entry.singletonTaken });
        return setState(failure(answer.code));
      }
      const answer = await actions.restoreAssets(tenantSlug, [row.id]);
      if (!answer.ok) return setState(failure(answer.code));
      const result = answer.results.find((r) => r.id === row.id)?.result;
      if (result === 'restored') return setState({ step: 'restored', href: `/t/${encodeURIComponent(tenantSlug)}/assets/${row.id}` });
      setState({ step: 'refused', message: result === 'not_trashed' || result === 'not_found' ? p.gone : t.trash.failed });
    } catch {
      setState(failure('error'));
    }
  };

  /** Runs the purge; the answer is the row's new state (deleted) or the dialog's (anything else). */
  const purge = async (): Promise<RowState> => {
    try {
      let outcome: { result: PurgeResult; uses: TrashUse[] } | undefined;
      if (row.kind === 'entry') {
        const answer = await actions.purgeEntry(tenantSlug, row.id);
        if (!answer.ok) return failure(answer.code);
        outcome = answer;
      } else {
        const answer = await actions.purgeAssets(tenantSlug, [row.id]);
        if (!answer.ok) return failure(answer.code);
        outcome = answer.results.find((r) => r.id === row.id);
      }
      if (!outcome) return failure('error');
      return outcome.result === 'deleted' ? { step: 'purged' } : purgeRefusal(row.kind, outcome.result, outcome.uses);
    } catch {
      return failure('error');
    }
  };

  const done = state.step === 'restored' || state.step === 'purged';
  const busy = state.step === 'busy' || ask !== null;
  const name = row.title ?? t.entries.untitled;
  return (
    <li className="trash-row" data-trash-id={row.id}>
      {row.kind === 'asset' && row.fileKind ? (
        <FileThumb file={{ id: row.id, kind: row.fileKind, thumbUrl: row.thumbUrl }} />
      ) : (
        <span className="trash-icon">
          <Icon name="file" size={20} />
        </span>
      )}
      <div className="trash-main">
        <span className={row.title ? 'trash-title' : 'trash-title text-muted'}>{name}</span>
        <span className="help">{[row.kindLabel, row.deleted, row.purge].filter((s) => s !== '').join(' · ')}</span>
      </div>
      {done ? null : (
        <div className="acts">
          <Button size="sm" disabled={busy} onClick={() => void restore()}>
            {t.trash.restore}
          </Button>
          <Button ref={purgeButton} size="sm" variant="danger" disabled={busy} onClick={() => setAsk({ step: 'asking' })}>
            {t.trash.purge}
          </Button>
        </div>
      )}
      {ask !== null ? (
        <Dialog
          title={ask.step === 'refused' ? p.purgeRefusedTitle : t.trash.purgeTitle}
          icon={{ name: 'warning', danger: true }}
          returnFocus={purgeButton}
          testId="trash-purge"
          onClosed={() => setAsk(null)}
        >
          {(close, lock) =>
            ask.step === 'refused' ? (
              <div className="dlg-ask">
                <div role="alert" className="dlg-ask">
                  <p>{ask.message}</p>
                  {ask.uses && ask.uses.length > 0 ? <UsesList uses={ask.uses} /> : null}
                </div>
                <div className="dlg-acts">
                  <Button ref={refusalClose} onClick={close} data-autofocus="">
                    {t.app.helpDialog.close}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="dlg-ask" role="group" aria-label={t.trash.purgeTitle}>
                <p>{t.trash.purgeBody}</p>
                <p className="help">{[`„${name}“`, row.kindLabel].join(' · ')}</p>
                <div className="dlg-acts">
                  <Button disabled={ask.step === 'busy'} onClick={close} data-autofocus="">
                    {t.trash.cancel}
                  </Button>
                  <Button
                    variant="irreversible"
                    disabled={ask.step === 'busy'}
                    onClick={() => {
                      setAsk({ step: 'busy' });
                      lock(true);
                      void purge().then((next) => {
                        lock(false);
                        if (next.step === 'refused') {
                          setAsk({ step: 'refused', message: next.message, uses: next.uses });
                        } else {
                          setState(next);
                          close();
                        }
                      });
                    }}
                  >
                    {ask.step === 'busy' ? t.trash.deleting : t.trash.purgeConfirmButton}
                  </Button>
                </div>
              </div>
            )
          }
        </Dialog>
      ) : null}
      {state.step === 'restored' ? (
        <Notice as="div" tone="success" role="status">
          <span>
            {p.restored} <Link href={state.href}>{row.kind === 'entry' ? p.openEntry : p.openFile}</Link>
          </span>
        </Notice>
      ) : state.step === 'purged' ? (
        <Notice tone="success" role="status">
          {p.purged}
        </Notice>
      ) : state.step === 'refused' ? (
        <Notice as="div" tone="error" role="alert">
          <span>{state.message}</span>
        </Notice>
      ) : null}
    </li>
  );
}

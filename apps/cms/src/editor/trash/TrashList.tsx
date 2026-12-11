'use client';

import Link from 'next/link';
import { useState } from 'react';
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
  | { step: 'idle' | 'asking' | 'busy' }
  | { step: 'restored'; href: string }
  | { step: 'purged' }
  | { step: 'refused'; message: string; uses?: TrashUse[] };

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
 * title, when and by whom it was deleted and the days left, „Endurheimta" and „Eyða endanlega",
 * which asks first. A refusal says why, in the row: where the item is used (with links), still on
 * the site in an older version, or being taken off the site. A restored entry or file links to its
 * page; an item deleted for good says so.
 */
export function TrashList({ tenantSlug, rows, actions = ACTIONS }: { tenantSlug: string; rows: TrashRow[]; actions?: TrashActions }) {
  const [states, setStates] = useState<Record<string, RowState>>({});
  const set = (id: string, state: RowState) => setStates((current) => ({ ...current, [id]: state }));

  const restore = async (row: TrashRow) => {
    set(row.id, { step: 'busy' });
    try {
      if (row.kind === 'entry') {
        const answer = await actions.restoreEntry(row.id);
        if (answer.ok) return set(row.id, { step: 'restored', href: answer.href });
        if (answer.code === 'slug_taken') return set(row.id, { step: 'refused', message: t.trash.entry.slugTaken });
        if (answer.code === 'singleton_taken') return set(row.id, { step: 'refused', message: t.trash.entry.singletonTaken });
        return set(row.id, failure(answer.code));
      }
      const answer = await actions.restoreAssets(tenantSlug, [row.id]);
      if (!answer.ok) return set(row.id, failure(answer.code));
      const result = answer.results.find((r) => r.id === row.id)?.result;
      if (result === 'restored') return set(row.id, { step: 'restored', href: `/t/${encodeURIComponent(tenantSlug)}/assets/${row.id}` });
      set(row.id, { step: 'refused', message: result === 'not_trashed' || result === 'not_found' ? p.gone : t.trash.failed });
    } catch {
      set(row.id, failure('error'));
    }
  };

  const purge = async (row: TrashRow) => {
    set(row.id, { step: 'busy' });
    try {
      let outcome: { result: PurgeResult; uses: TrashUse[] } | undefined;
      if (row.kind === 'entry') {
        const answer = await actions.purgeEntry(tenantSlug, row.id);
        if (!answer.ok) return set(row.id, failure(answer.code));
        outcome = answer;
      } else {
        const answer = await actions.purgeAssets(tenantSlug, [row.id]);
        if (!answer.ok) return set(row.id, failure(answer.code));
        outcome = answer.results.find((r) => r.id === row.id);
      }
      if (!outcome) return set(row.id, failure('error'));
      set(row.id, outcome.result === 'deleted' ? { step: 'purged' } : purgeRefusal(row.kind, outcome.result, outcome.uses));
    } catch {
      set(row.id, failure('error'));
    }
  };

  return (
    <ul className="card trash-list" data-testid="trash-list">
      {rows.map((row) => {
        const state = states[row.id] ?? { step: 'idle' };
        const done = state.step === 'restored' || state.step === 'purged';
        const busy = state.step === 'busy';
        return (
          <li key={row.id} className="trash-row" data-trash-id={row.id}>
            {row.kind === 'asset' && row.fileKind ? (
              <FileThumb file={{ id: row.id, kind: row.fileKind, thumbUrl: row.thumbUrl }} />
            ) : (
              <span className="trash-icon">
                <Icon name="file" size={20} />
              </span>
            )}
            <div className="trash-main">
              <span className={row.title ? 'trash-title' : 'trash-title text-muted'}>
                {row.title ?? t.entries.untitled}
              </span>
              <span className="help">{[row.kindLabel, row.deleted, row.purge].filter((s) => s !== '').join(' · ')}</span>
            </div>
            {done ? null : (
              <div className="acts">
                <Button size="sm" disabled={busy || state.step === 'asking'} onClick={() => void restore(row)}>
                  {t.trash.restore}
                </Button>
                <Button size="sm" variant="danger" disabled={busy || state.step === 'asking'} onClick={() => set(row.id, { step: 'asking' })}>
                  {t.trash.purge}
                </Button>
              </div>
            )}
            {state.step === 'asking' ? (
              <div className="trash-ask" role="group" aria-label={t.trash.purge}>
                <span className="text-sm">{t.trash.purgeConfirm}</span>
                <Button size="sm" variant="danger" onClick={() => void purge(row)}>
                  {t.trash.purgeConfirmButton}
                </Button>
                <Button size="sm" onClick={() => set(row.id, { step: 'idle' })}>
                  {t.trash.cancel}
                </Button>
              </div>
            ) : null}
            {state.step === 'restored' ? (
              <Notice as="div" tone="success" role="status">
                <span>
                  {p.restored}{' '}
                  <Link href={state.href}>{row.kind === 'entry' ? p.openEntry : p.openFile}</Link>
                </span>
              </Notice>
            ) : state.step === 'purged' ? (
              <Notice tone="success" role="status">
                {p.purged}
              </Notice>
            ) : state.step === 'refused' ? (
              <Notice as="div" tone="error" role="alert">
                <span>{state.message}</span>
                {state.uses && state.uses.length > 0 ? <UsesList uses={state.uses} /> : null}
              </Notice>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

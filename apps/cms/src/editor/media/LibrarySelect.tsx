'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { trashAssetsAction, type TrashAssetsResult, type TrashUse } from '@/app/(editor)/t/[tenant]/trash-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Notice';
import { UsesList } from '../trash/UsesList';
import { selectedLine, trashedLine } from '../trash/words';
import { SELECTION_SLOT_ID, type LibraryView } from './library-filter';
import { LibraryFiles, type LibraryFile } from './LibraryFiles';
import type { FileRow } from './publication-state';
import { useLibraryBadges } from './use-library-badges';

const NO_ROWS: FileRow[] = [];
import { TrashQuestion } from './TrashQuestion';

/** The bar in the toolbar's slot, once the page has it; in place before that, or where there is none. */
function SelectionSlot({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(SELECTION_SLOT_ID)), []);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

type Props = {
  tenantSlug: string;
  view: LibraryView;
  files: LibraryFile[];
  activeId: string | null;
  trash?: (tenantSlug: string, ids: string[]) => Promise<TrashAssetsResult>;
  /**
   * Stage 6's badges: the tenant and its files with recent activity as the page read them
   * (`api.asset_publication`). Absent where the tenant's automatic releases are off: no badge.
   */
  publication?: { tenantId: string; rows: FileRow[] };
};

/** What one „Eyða" of several files did: how many went to the trash, which are in use, and whether any failed. */
type Summary = { trashed: number; inUse: { id: string; filename: string; uses: TrashUse[] }[]; failed: boolean; signedOut: boolean };

/**
 * The library's files with „Eyða" for several at once (H2; Phase C, workstream 2): every card has a
 * checkbox, and once one is ticked a bar over the toolbar's tabs says how many, with „Hætta við"
 * and „Eyða". „Eyða" asks
 * first, in a dialog, and sends the ticked files to the trash in one call (`api.trash_assets`, at
 * most 200). Then a short summary beside the files: how many went to the trash, and each file
 * refused because it is in use, with the entries that use it (those stay ticked). Files that went
 * are hidden at once and the page is read again.
 */
export function LibrarySelect({ tenantSlug, view, files, activeId, trash = trashAssetsAction, publication }: Props) {
  const badges = useLibraryBadges(publication?.tenantId ?? null, publication?.rows ?? NO_ROWS);
  const router = useRouter();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [summary, setSummary] = useState<Summary | null>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef(false);
  const d = t.trash;

  const shown = files.filter((f) => !gone.has(f.id));
  const picked = shown.filter((f) => selected.has(f.id)).map((f) => f.id);
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const run = async () => {
    let answer: TrashAssetsResult;
    try {
      answer = await trash(tenantSlug, picked);
    } catch {
      answer = { ok: false, code: 'error' };
    }
    if (!answer.ok) {
      setSummary({ trashed: 0, inUse: [], failed: answer.code !== 'auth', signedOut: answer.code === 'auth' });
      return;
    }
    const names = new Map(files.map((f) => [f.id, f.filename]));
    const went = answer.results.filter((r) => r.result === 'trashed' || r.result === 'already_trashed').map((r) => r.id);
    const inUse = answer.results.filter((r) => r.result === 'in_use').map((r) => ({ id: r.id, filename: names.get(r.id) ?? r.id, uses: r.uses }));
    setSummary({ trashed: went.length, inUse, failed: answer.results.some((r) => r.result === 'not_found' || r.result === 'tenant_inactive'), signedOut: false });
    setGone((current) => new Set([...current, ...went]));
    setSelected(new Set(inUse.map((r) => r.id)));
    // With nothing left ticked the bar goes, and its „Eyða" with it: focus goes to the files.
    if (inUse.length === 0) focusAfter.current = true;
    if (went.length > 0) router.refresh();
  };

  return (
    <>
      {picked.length > 0 ? (
        <SelectionSlot>
        <div className="lib-select" role="region" aria-label={d.library.selection} data-testid="library-select">
          <span>{selectedLine(picked.length)}</span>
          <Button size="sm" className="lib-select-cancel" onClick={() => setSelected(new Set())}>
            {d.cancel}
          </Button>
          <Button ref={deleteButton} size="sm" className="lib-select-delete" aria-haspopup="dialog" disabled={asking} onClick={() => setAsking(true)}>
            {d.delete}
          </Button>
        </div>
        </SelectionSlot>
      ) : null}
      {/* Always present, so the first count is announced too. */}
      <span className="sr-only" aria-live="polite" data-testid="library-select-count">
        {picked.length > 0 ? selectedLine(picked.length) : ''}
      </span>
      {asking ? (
        <Dialog
          title={picked.length === 1 ? d.file.title : d.library.titleMany.replace('{n}', String(picked.length))}
          icon={{ name: 'trash', danger: true }}
          onClosed={() => {
            setAsking(false);
            if (focusAfter.current) {
              focusAfter.current = false;
              document.querySelector<HTMLElement>('a[data-file-id][tabindex="0"], a[data-file-id]')?.focus();
            }
          }}
          returnFocus={deleteButton}
          testId="library-trash-confirm"
        >
          {(close, lock) => <TrashQuestion count={picked.length} run={run} close={close} lock={lock} />}
        </Dialog>
      ) : null}
      {summary ? (
        <Notice as="div" tone={summary.inUse.length > 0 || summary.failed || summary.signedOut ? 'warning' : 'success'} role="status" data-testid="library-trash-summary">
          {summary.trashed > 0 ? <strong>{trashedLine(summary.trashed)}</strong> : null}
          {summary.inUse.map((file) => (
            <div key={file.id}>
              <p>{d.library.inUse.replace('{name}', file.filename)}</p>
              <UsesList uses={file.uses} />
            </div>
          ))}
          {summary.signedOut ? <p>{t.editor.signedOut}</p> : summary.failed ? <p>{d.failed}</p> : null}
        </Notice>
      ) : null}
      <LibraryFiles view={view} files={shown} activeId={activeId} selection={{ selected, toggle }} badges={badges} />
    </>
  );
}

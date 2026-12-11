'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { trashAssetsAction, type TrashAssetsResult, type TrashUse } from '@/app/(editor)/t/[tenant]/trash-actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';
import { UsesList } from '../trash/UsesList';
import { selectedLine, trashedLine } from '../trash/words';
import type { LibraryView } from './library-filter';
import { LibraryFiles, type LibraryFile } from './LibraryFiles';

type Props = {
  tenantSlug: string;
  view: LibraryView;
  files: LibraryFile[];
  activeId: string | null;
  trash?: (tenantSlug: string, ids: string[]) => Promise<TrashAssetsResult>;
};

/** What one „Eyða" of several files did: how many went to the trash, which are in use, and whether any failed. */
type Summary = { trashed: number; inUse: { id: string; filename: string; uses: TrashUse[] }[]; failed: boolean; signedOut: boolean };

/**
 * The library's files with „Eyða" for several at once (H2, docs-1.0:docs/plans/2026-12-03-trash.md section
 * 7): „Velja skrár" gives each file a checkbox; „Eyða" asks first and sends the picked files to the
 * trash in one call (`api.trash_assets`, at most 200). Then a short summary: how many went to the
 * trash, and each file refused because it is in use, with the entries that use it. Files that went
 * are hidden at once and the page is read again.
 */
export function LibrarySelect({ tenantSlug, view, files, activeId, trash = trashAssetsAction }: Props) {
  const router = useRouter();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [summary, setSummary] = useState<Summary | null>(null);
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
  const stop = () => {
    setSelecting(false);
    setSelected(new Set());
    setAsking(false);
  };

  const run = async () => {
    setBusy(true);
    let answer: TrashAssetsResult;
    try {
      answer = await trash(tenantSlug, picked);
    } catch {
      answer = { ok: false, code: 'error' };
    }
    setBusy(false);
    setAsking(false);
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
    if (inUse.length === 0) setSelecting(false);
    if (went.length > 0) router.refresh();
  };

  return (
    <>
      <div className="lib-select" data-testid="library-select">
        {selecting ? (
          <>
            <span className="text-sm" aria-live="polite">
              {selectedLine(picked.length)}
            </span>
            <Button variant="danger" size="sm" disabled={picked.length === 0 || busy || asking} onClick={() => setAsking(true)}>
              {d.delete}
            </Button>
            <Button size="sm" disabled={busy} onClick={stop}>
              {d.cancel}
            </Button>
          </>
        ) : (
          <Button size="sm" onClick={() => setSelecting(true)}>
            {d.library.select}
          </Button>
        )}
      </div>
      {asking ? (
        <Notice as="div" tone="warning" role="alert" data-testid="library-trash-confirm">
          <strong>{picked.length === 1 ? d.file.confirm : d.library.confirmMany.replace('{n}', String(picked.length))}</strong>
          <div className="note-acts">
            <Button variant="danger" size="sm" disabled={busy} onClick={() => void run()}>
              {busy ? d.deleting : d.confirmButton}
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setAsking(false)}>
              {d.cancel}
            </Button>
          </div>
        </Notice>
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
      <LibraryFiles view={view} files={shown} activeId={activeId} selection={selecting ? { selected, toggle } : undefined} />
    </>
  );
}

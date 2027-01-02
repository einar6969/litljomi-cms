'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { registerAssetAction } from '@/app/(editor)/t/[tenant]/asset-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button, buttonClasses } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import type { UploadReason } from './upload-queue';
import { pasteOf } from '../paste-files';
import { uploadRefusalOf } from '../friction';
import { reportUploadRejected } from '../report-friction';
import { acceptFor, isPdfMime, isSvgMime, isSvgRefusal, prepareUpload, uploadWithProgress } from '../upload';
import { hashOf, identicalFile, sameNameFile } from './identical';
import { uploadResult } from './library-format';
import { ReplaceFile } from './ReplaceFile';
import { MAX_BATCH, UploadQueue, type IdenticalFile, type QueueSnapshot, type UploadItem } from './upload-queue';

/** The id of the file input, so the empty library's own button can open it (`UploadTrigger`). */
export const UPLOAD_INPUT_ID = 'library-upload';


type Props = {
  tenantId: string;
  tenantSlug: string;
  /** The library's URL with the newest files first and nothing narrowed: where a batch's files are sure to show. */
  newestHref: string;
  /** The view in use may hide new files: a search, a filter, or another sort than newest first. */
  narrowed: boolean;
  /** False while the library is empty: its empty state carries the button instead. */
  showButton: boolean;
  /** The module takes PDFs (LB-32): the chooser offers them and the check before upload takes them. */
  documents?: boolean;
  /** The module takes SVGs (decision 122.7), as above. */
  svg?: boolean;
};

const EMPTY: QueueSnapshot = { items: [], signedOut: false, dropped: 0, progress: { done: 0, total: 0 }, result: null };

/** What a place takes besides pictures of pixels: PDFs, and SVGs, or SVGs alone. */
export type Taken = { documents?: boolean; svg?: boolean | 'only' };

const typeText = ({ documents = false, svg = false }: Taken): string =>
  svg === 'only' ? t.upload.typeSvgOnly : svg ? (documents ? t.upload.typeSvgDocuments : t.upload.typeSvg) : documents ? t.upload.typeDocuments : t.editor.image.type;

/** A failed file's reason, in words; the type line names what the place takes. */
export function reasonText(reason: UploadReason, taken: Taken): string {
  if (isSvgRefusal(reason)) return t.upload.svg[reason];
  switch (reason) {
    case 'type':
      return typeText(taken);
    case 'size':
      return t.editor.image.size;
    case 'pdfSize':
      return t.upload.pdfSize;
    case 'pdf':
      return t.upload.pdfUnreadable;
    case 'error':
      return t.upload.failed;
  }
}

const isDocumentName = (name: string): boolean => /\.pdf$/i.test(name);

function stateText(item: UploadItem, taken: Taken): string {
  switch (item.state) {
    case 'waiting':
      return t.upload.waiting;
    case 'uploading':
      return t.upload.uploading.replace('{p}', String(item.progress));
    case 'processing':
      return t.upload.processing;
    case 'done':
      return item.scanned ? t.library.scanned : t.upload.done;
    case 'identical':
      return t.upload.identical.replace('{name}', item.identical?.filename ?? '');
    case 'sameName':
      return isDocumentName(item.name) ? t.upload.sameNameDocument : t.upload.sameName;
    case 'failed':
      return reasonText(item.reason ?? 'error', taken);
  }
}

/**
 * The library's upload (docs-1.0:docs/plans/media-library.md section 6.2, slice L5): "Hlaða upp" opens the
 * file chooser for several files, and files dropped anywhere on the page are taken the same way.
 * Each file is checked, uploaded straight to storage with the editor's session (three at a time,
 * with its percentage) and registered by the server, which makes its thumbnail (`UploadQueue`).
 * Each row shows its state, or its reason and "Reyna aftur". The progress is one polite live
 * region; a failure is an alert. When a batch has brought files, the library reads the view in use
 * again (its search, filter, sort and open file stay), and one sentence says how many arrived and
 * how many failed; where that view may hide them, a link beside the sentence shows the newest files.
 * A picture pasted on the page (not into a text field, and not while a dialog is open) is taken as a
 * dropped one is (`paste-files.ts`).
 */
export function LibraryUpload({ tenantId, tenantSlug, newestHref, narrowed, showButton, documents = false, svg = false }: Props) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [snapshot, setSnapshot] = useState(EMPTY);
  const [dragging, setDragging] = useState(false);
  /** The files that have arrived to take another's place, each asked about in turn (MD-02). */
  const [replacing, setReplacing] = useState<readonly { from: string; to: string }[]>([]);
  const queue = useRef<UploadQueue | null>(null);
  // The same address again: the counts, the tabs and the files as the view in use lists them now.
  const reload = useRef(() => {});
  reload.current = () => router.refresh();

  /** The queue, made on first use: only in the browser, which its client needs. */
  const getQueue = (): UploadQueue => {
    if (queue.current === null) {
      const client = createBrowserEditorClient();
      queue.current = new UploadQueue({
        prepare: (file) => {
          const prepared = prepareUpload(file, tenantId, documents, svg);
          if (!prepared.ok) reportUploadRejected(uploadRefusalOf(file, prepared.reason));
          return prepared;
        },
        upload: (path, file, onProgress) => uploadWithProgress(client, path, file, onProgress),
        register: (prepared) => registerAssetAction(tenantSlug, prepared.assetId, prepared.path, prepared.filename, prepared.name),
        hash: hashOf,
        identical: (hash) => identicalFile(client, tenantId, hash),
        sameName: (prepared, file) => sameNameFile(client, tenantId, prepared.name, isPdfMime(file.type) ? 'document' : isSvgMime(file.type) ? 'svg' : 'image'),
        onReplace: (pair) => setReplacing((all) => [...all, pair]),
        onChange: setSnapshot,
        onBatchEnd: (result) => {
          if (result.done > 0) reload.current();
        },
      });
    }
    return queue.current;
  };

  // Files dragged over the page: the whole page takes them.
  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      getQueue().add(event.dataTransfer?.files ?? []);
    };
    // A picture pasted on the page. A dialog over the page has the paste to itself.
    const paste = (event: ClipboardEvent) => {
      const found = pasteOf(event);
      if (found === null || found.focus?.closest('dialog') || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      getQueue().add(found.files);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, []);

  const { items, signedOut, dropped, result } = snapshot;
  const shown = items.length > 0 || result !== null || dropped > 0 || signedOut;

  return (
    <>
      <input
        ref={input}
        id={UPLOAD_INPUT_ID}
        type="file"
        accept={acceptFor(documents, svg)}
        multiple
        hidden
        onChange={(e) => {
          getQueue().add(e.target.files ?? []);
          e.target.value = '';
        }}
      />
      {showButton ? (
        <div className="lib-up">
          <Button variant="ink" onClick={() => input.current?.click()}>
            <Icon name="upload" />
            {t.library.upload}
          </Button>
        </div>
      ) : null}
      {dragging ? (
        <div className="lib-dropping" aria-hidden="true">
          <Icon name="upload" size={20} />
          {t.upload.title}
        </div>
      ) : null}
      {shown ? (
        <section className="card sub lib-queue" aria-labelledby="upload-title" data-testid="upload-queue">
          <h2 id="upload-title">{t.upload.title}</h2>
          <UploadQueueView
            snapshot={snapshot}
            queue={getQueue}
            taken={{ documents, svg }}
            existing={(file) => (
              <Link href={`${newestHref}${newestHref.includes('?') ? '&' : '?'}file=${file.id}`} scroll={false} className={buttonClasses('secondary', 'sm')} aria-label={`${t.upload.see}: ${file.filename}`}>
                {t.upload.see}
              </Link>
            )}
            // The files arrived, and the search, the filter or the sort in use may not show them.
            note={
              narrowed && result !== null && result.done > 0 ? (
                <p className="lib-newest">
                  <Link href={newestHref} className="lnk">
                    {t.upload.showNewest}
                  </Link>
                </p>
              ) : null
            }
          />
        </section>
      ) : null}
      {replacing[0] ? (
        <ReplaceFile
          key={replacing[0].to}
          tenantId={tenantId}
          tenantSlug={tenantSlug}
          {...replacing[0]}
          onClosed={(changed) => {
            setReplacing((all) => all.slice(1));
            if (changed) reload.current();
          }}
        />
      ) : null}
    </>
  );
}

/** The empty library's "Hlaða upp": opens the same file chooser as the head's. */
export function UploadTrigger() {
  return (
    <Button variant="ink" onClick={() => document.getElementById(UPLOAD_INPUT_ID)?.click()}>
      <Icon name="upload" />
      {t.library.upload}
    </Button>
  );
}

/**
 * A queue's state (plan section 6.2): the live summary ("3 af 12", then the batch's sentence), the
 * files left out of a batch, the lost session with its way back, and a row per file with its state,
 * or its reason and "Reyna aftur". The library's upload and the picker's show the same. `note`: what
 * the library adds under the summary (the way to the newest files). `existing`: what can be done with a
 * file the library already has, beside uploading another copy.
 */
export function UploadQueueView({ snapshot, queue, taken = {}, note, existing }: { snapshot: QueueSnapshot; queue: () => UploadQueue; taken?: Taken; note?: ReactNode; existing?: (file: IdenticalFile, key: number) => ReactNode }) {
  const { items, signedOut, dropped, progress, result } = snapshot;
  const running = progress.total > 0 && result === null;
  return (
    <>
      <p aria-live="polite" className="tabular-nums" data-testid="upload-summary">
        {running
          ? t.upload.progress.replace('{done}', String(progress.done)).replace('{total}', String(progress.total))
          : result
            ? uploadResult(result.done, result.failed, result.identical, result.asked)
            : ''}
      </p>
      {note}
      {dropped > 0 ? <Notice tone="warning">{t.upload.tooMany.replace('{max}', String(MAX_BATCH))}</Notice> : null}
      {signedOut ? (
        <Notice as="div" tone="error" role="alert">
          <strong>{t.editor.signedOut}</strong>
          <div className="note-acts">
            <a href="/login" target="_blank" rel="noreferrer">
              {t.editor.signIn}
            </a>
            <Button size="sm" onClick={() => queue().resume()}>
              {t.editor.retry}
            </Button>
          </div>
        </Notice>
      ) : null}
      {items.length > 0 ? (
        <ul className="lib-up-list">
          {items.map((item) => (
            <li key={item.key} data-state={item.state}>
              {item.state === 'done' ? (
                // Arrived: a check draws in the image's place (app/styles, .up-check).
                <svg className="ic ic-line up-check" viewBox="0 0 24 24" aria-hidden="true">
                  <path pathLength={1} d="M4 12.5 9 17.5 20 6.5" />
                </svg>
              ) : (
                <Icon name="images" />
              )}
              <span className="lib-up-name">{item.name}</span>
              {item.state === 'failed' ? (
                <span role="alert" className="err">
                  {stateText(item, taken)}
                </span>
              ) : (
                <span className="help">{stateText(item, taken)}</span>
              )}
              {/* The bar moves by transform, never width (docs/design-system.md, "Motion"); the words say the percentage. */}
              {item.state === 'uploading' ? (
                <span className="up-bar" aria-hidden="true">
                  <i style={{ transform: `scaleX(${Math.min(100, Math.max(0, item.progress)) / 100})` }} />
                </span>
              ) : null}
              {['failed', 'waiting', 'identical', 'sameName', 'done'].includes(item.state) && (item.state !== 'done' || item.scanned) ? (
                <span className="acts">
                  {item.state === 'identical' && item.identical ? (
                    <>
                      {existing?.(item.identical, item.key)}
                      <Button size="sm" onClick={() => queue().uploadAnyway(item.key)} aria-label={`${t.upload.anyway}: ${item.name}`}>
                        {t.upload.anyway}
                      </Button>
                    </>
                  ) : null}
                  {item.state === 'sameName' ? (
                    <>
                      <Button size="sm" onClick={() => queue().replace(item.key)} aria-label={`${isDocumentName(item.name) ? t.upload.replaceDocument : t.upload.replace}: ${item.name}`}>
                        {isDocumentName(item.name) ? t.upload.replaceDocument : t.upload.replace}
                      </Button>
                      <Button size="sm" onClick={() => queue().uploadAnyway(item.key)} aria-label={`${t.upload.keepBoth}: ${item.name}`}>
                        {t.upload.keepBoth}
                      </Button>
                    </>
                  ) : null}
                  {item.state === 'failed' && item.reason === 'error' ? (
                    <Button size="sm" onClick={() => queue().retry(item.key)}>
                      {t.editor.retry}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="quiet" onClick={() => queue().remove(item.key)} aria-label={`${t.upload.remove}: ${item.name}`}>
                    {t.upload.remove}
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

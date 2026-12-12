'use client';

import { useEffect, useId, useRef, useState, type CSSProperties, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { pickerFilesAction, registerAssetAction, type PickerFile } from '@/app/(editor)/t/[tenant]/asset-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button } from '@/ui/Button';
import { showModalFrom, useDialogExit } from '@/ui/dialog-exit';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { MAX_QUERY_LENGTH } from '../entry-list-filter';
import { useEditorTenant } from '../form/tenant-context';
import { isPdfMime, prepareUpload, uploadWithProgress } from '../upload';
import { FileThumb } from './LibraryFiles';
import { MAX_LIBRARY_PAGE } from './library-filter';
import { fileMeta } from './library-format';
import { UploadQueueView } from './LibraryUpload';
import { confirmLabel, selectedLine, selectUploaded, toggleSelection, type PickedFile, type PickMode } from './picker-selection';
import { UploadQueue, type QueueSnapshot } from './upload-queue';

const ACCEPT = { image: 'image/jpeg,image/png,image/webp', document: 'application/pdf' } as const;
const EMPTY: QueueSnapshot = { items: [], signedOut: false, dropped: 0, progress: { done: 0, total: 0 }, result: null };

type Props = {
  /** One file for an image field, several for a list of images. */
  mode: PickMode;
  /** The field the files are for, named under the dialog's title. */
  fieldLabel: string;
  /** The chosen files, in the order chosen. The dialog closes after. */
  onPick: (files: PickedFile[]) => void;
  /** Called once the dialog has closed and its exit has run, whether or not anything was chosen. */
  onClose: () => void;
  /**
   * What is listed and taken: images (the default), or PDFs, for a link in a rich-text field with
   * `documents` (LB-32; the server refuses `document` for a module without documents).
   */
  kind?: 'image' | 'document';
};

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

/**
 * The library in pick mode (docs-1.0:docs/plans/media-library.md sections 6.3 and 6.4, slice L6): a native
 * modal `<dialog>`, rendered outside the form, titled for its mode and naming the field. It lists
 * the tenant's images, newest first, 60 at a time, with a search (`pickerFilesAction`). The files
 * are a listbox, one tab stop: the arrow keys, Home and End move, a click or Space selects (in
 * 'many' in the order chosen, which is the order the form receives them in), Enter confirms; the
 * count is announced politely. The dialog can upload too, through the library's queue: files that
 * arrive come selected, in the order they were chosen, and the list shows them first. Escape and
 * the close button close it; focus goes back to the control that opened it as it closes, and
 * `onClose` is called once its exit has run (ui/dialog-exit.ts). Chosen files reach `onPick` at once.
 */
export function LibraryPicker({ mode, fieldLabel, onPick, onClose, kind = 'image' }: Props) {
  const documents = kind === 'document';
  const tenant = useEditorTenant();
  const uid = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [files, setFiles] = useState<PickerFile[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [failure, setFailure] = useState<'auth' | 'error' | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  // The selection as it was before its last change: a badge whose number changed slides to it.
  const [marked, setMarked] = useState<{ now: string[]; before: string[] }>({ now: selected, before: [] });
  if (marked.now !== selected) setMarked({ now: selected, before: marked.now });
  // The grid's first files arrive in a short stagger (the Motion Lab's); later pages and searches at once.
  const [settled, setSettled] = useState(false);
  const [current, setCurrent] = useState(0);
  const [snapshot, setSnapshot] = useState(EMPTY);
  /** Every file seen, for its default alt text once it has left the view (another search). */
  const known = useRef(new Map<string, PickedFile>());

  // Opened as a modal; as it closes, focus goes back to the control that opened it (once the
  // dialog is closed the page is no longer inert).
  const opener = useRef<Element | null>(null);
  const giveFocusBack = () => {
    const back = opener.current;
    if (back instanceof HTMLElement && back.isConnected) back.focus();
  };
  const leave = useDialogExit(dialog, onClose);
  const close = () => leave(giveFocusBack);
  useEffect(() => {
    opener.current = document.activeElement;
    const element = dialog.current;
    if (element && !element.open) showModalFrom(element, opener.current);
    search.current?.focus();
    // Taken away without closing: focus is given back if it was lost.
    return () => {
      if (document.activeElement === null || document.activeElement === document.body) giveFocusBack();
    };
  }, []);

  useEffect(() => {
    let live = true;
    setFailure(null);
    pickerFilesAction(tenant.slug, query, page, kind)
      .then((result) => {
        if (!live) return;
        if (!result.ok) {
          setFailure(result.code === 'auth' ? 'auth' : 'error');
          return;
        }
        for (const f of result.files) known.current.set(f.id, { id: f.id, defaultAlt: f.defaultAlt, ...(documents ? { filename: f.filename } : {}) });
        setFiles(result.files);
        setHasMore(result.hasMore);
      })
      .catch(() => live && setFailure('error'));
    return () => {
      live = false;
    };
  }, [tenant.slug, query, page, reload, kind]);

  // Uploads inside the dialog (plan section 6.2's queue). Each registered file is remembered by the
  // File it came from, so the batch's files can be selected in the order they were chosen.
  const queue = useRef<UploadQueue | null>(null);
  const chosen = useRef<File[]>([]);
  const fileOfPath = useRef(new Map<string, File>());
  const idOfFile = useRef(new Map<File, string>());
  const arrived = useRef(() => {});
  arrived.current = () => {
    const ids = chosen.current.flatMap((f) => (idOfFile.current.has(f) ? [idOfFile.current.get(f)!] : []));
    chosen.current = chosen.current.filter((f) => !idOfFile.current.has(f));
    idOfFile.current.clear();
    for (const id of ids) if (!known.current.has(id)) known.current.set(id, { id, defaultAlt: null });
    setSelected((s) => selectUploaded(s, ids, mode));
    // The new files are the newest: the first page without a search shows them.
    setDraft('');
    setQuery('');
    setPage(1);
    setCurrent(0);
    setReload((n) => n + 1);
  };
  const getQueue = (): UploadQueue => {
    if (queue.current === null) {
      const client = createBrowserEditorClient();
      queue.current = new UploadQueue({
        prepare: (file) => {
          // A document picker takes PDFs only; an image picker, images only.
          const prepared = documents && !isPdfMime(file.type) ? ({ ok: false, reason: 'type' } as const) : prepareUpload(file, tenant.id, documents);
          if (prepared.ok) fileOfPath.current.set(prepared.path, file);
          return prepared;
        },
        upload: (path, file, onProgress) => uploadWithProgress(client, path, file, onProgress),
        register: async (prepared) => {
          const result = await registerAssetAction(tenant.slug, prepared.assetId, prepared.path, prepared.filename);
          const file = fileOfPath.current.get(prepared.path);
          if (result.ok && file) idOfFile.current.set(file, result.assetId);
          return result;
        },
        onChange: setSnapshot,
        onBatchEnd: (result) => {
          if (result.done > 0) arrived.current();
        },
      });
    }
    return queue.current;
  };
  const upload = (incoming: Iterable<File>) => {
    const all = [...incoming];
    const taken = mode === 'one' ? all.slice(0, 1) : all;
    if (taken.length === 0) return;
    chosen.current.push(...taken);
    getQueue().add(taken);
  };

  const pick = (ids: readonly string[]) => {
    if (ids.length === 0) return;
    onPick(ids.map((id) => known.current.get(id) ?? { id, defaultAlt: null }));
    close();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setQuery(draft.trim());
    setPage(1);
    setCurrent(0);
  };

  const clearSearch = () => {
    setDraft('');
    setQuery('');
    setPage(1);
    setCurrent(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const cards = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    const from = cards.indexOf(event.target as HTMLElement);
    const id = files?.[from]?.id;
    if (from === -1 || id === undefined) return;
    if (event.key === ' ') {
      event.preventDefault();
      setSelected((s) => toggleSelection(s, id, mode));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      pick(mode === 'one' || selected.length === 0 ? [id] : selected);
      return;
    }
    // The cards in the first row share its top: that many make a row.
    const columns = Math.max(1, cards.filter((c) => c.offsetTop === cards[0]!.offsetTop).length);
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, ArrowUp: from - columns, ArrowDown: from + columns, Home: 0, End: cards.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const target = to >= 0 && to < cards.length ? to : from;
    setCurrent(target);
    cards[target]?.focus();
  };

  const titleId = `${uid}-title`;
  const fieldId = `${uid}-field`;
  const many = mode === 'many';
  const showQueue = snapshot.items.length > 0 || snapshot.result !== null || snapshot.dropped > 0 || snapshot.signedOut;
  const focusable = files === null ? 0 : Math.min(current, Math.max(0, files.length - 1));
  const filled = files !== null && files.length > 0;
  useEffect(() => {
    if (!filled || settled) return;
    const done = setTimeout(() => setSettled(true), 600);
    return () => clearTimeout(done);
  }, [filled, settled]);

  let body;
  if (failure === 'auth') {
    body = (
      <Notice as="div" tone="error" role="alert">
        <strong>{t.editor.signedOut}</strong>
        <div className="note-acts">
          <a href="/login" target="_blank" rel="noreferrer">
            {t.editor.signIn}
          </a>
          <Button size="sm" onClick={() => setReload((n) => n + 1)}>
            {t.editor.retry}
          </Button>
        </div>
      </Notice>
    );
  } else if (failure === 'error') {
    body = (
      <Notice as="div" tone="error" role="alert">
        {t.picker.loadError}
        <div className="note-acts">
          <Button size="sm" onClick={() => setReload((n) => n + 1)}>
            {t.editor.retry}
          </Button>
        </div>
      </Notice>
    );
  } else if (files === null) {
    body = null;
  } else if (files.length === 0) {
    body = query ? (
      <div className="card empty">
        <p>{t.library.none}</p>
        <Button variant="quiet" onClick={clearSearch}>
          {t.entries.filter.clear}
        </Button>
      </div>
    ) : (
      <div className="card empty">
        <p>{documents ? t.editor.richText.noFiles : t.picker.empty}</p>
      </div>
    );
  } else {
    body = (
      <>
        <ul ref={list} role="listbox" aria-labelledby={titleId} aria-multiselectable={many || undefined} className={settled ? 'lib-grid picker-grid' : 'lib-grid picker-grid stagger'} data-testid="picker-grid" onKeyDown={onKeyDown}>
          {files.map((f, i) => {
            const position = selected.indexOf(f.id);
            const before = marked.before.indexOf(f.id);
            return (
              <li
                key={f.id}
                role="option"
                aria-selected={position !== -1}
                aria-label={f.defaultAlt?.trim() ? `${f.filename}, ${f.defaultAlt}` : f.filename}
                tabIndex={i === focusable ? 0 : -1}
                data-file-id={f.id}
                className="lib-card picker-card"
                style={{ '--i': Math.min(i, 8) } as CSSProperties}
                onFocus={() => setCurrent(i)}
                onClick={() => setSelected((s) => toggleSelection(s, f.id, mode))}
                onDoubleClick={() => mode === 'one' && pick([f.id])}
              >
                <FileThumb file={{ id: f.id, kind, thumbUrl: f.thumbUrl }} />
                <span className="lib-name">{f.filename}</span>
                <span className="lib-meta mono">{fileMeta(f)}</span>
                {position !== -1 ? (
                  <span className="picker-mark" aria-hidden="true">
                    {many ? (
                      <span key={position} className={before !== -1 && before !== position ? 'picker-n picker-n-moved' : 'picker-n'}>
                        {position + 1}
                      </span>
                    ) : (
                      <Icon name="check" />
                    )}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
        {hasMore && page < MAX_LIBRARY_PAGE ? (
          <Button className="lib-more" onClick={() => setPage(page + 1)}>
            {t.library.more}
          </Button>
        ) : null}
      </>
    );
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="picker"
      aria-labelledby={`${titleId} ${fieldId}`}
      data-testid="library-picker"
      onClose={close}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        upload(e.dataTransfer.files);
      }}
    >
      <div className="picker-head">
        <div className="lib-h">
          <h2 id={titleId}>{documents ? t.editor.richText.pickFile : many ? t.picker.titleMany : t.picker.titleOne}</h2>
          <p id={fieldId} className="help">
            {fieldLabel}
          </p>
        </div>
        <button type="button" className="icbtn" aria-label={t.library.detail.close} onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      <div className="picker-tools">
        <form role="search" aria-label={t.entries.filter.label} className="search" onSubmit={submit}>
          <label htmlFor={`${uid}-search`} className="sr-only">
            {t.library.search}
          </label>
          <Icon name="search" />
          <input ref={search} id={`${uid}-search`} type="search" placeholder={t.library.search} maxLength={MAX_QUERY_LENGTH} value={draft} onChange={(e) => setDraft(e.target.value)} />
        </form>
        <input
          ref={uploadInput}
          type="file"
          accept={ACCEPT[kind]}
          multiple={many}
          hidden
          onChange={(e) => {
            upload(e.target.files ?? []);
            e.target.value = '';
          }}
        />
        <Button onClick={() => uploadInput.current?.click()}>
          <Icon name="upload" />
          {t.library.upload}
        </Button>
      </div>
      {showQueue ? (
        <div className="picker-queue">
          <UploadQueueView snapshot={snapshot} queue={getQueue} documents={documents} />
        </div>
      ) : null}
      <div className="picker-body">{body}</div>
      <div className="picker-foot">
        {/* Not role="status": the form's save status is the page's one status region. */}
        <p aria-live="polite" className="help tabular-nums" data-testid="picker-count">
          {many && selected.length > 0 ? selectedLine(selected.length) : ''}
        </p>
        <Button variant="ink" data-testid="picker-confirm" disabled={selected.length === 0} onClick={() => pick(selected)}>
          {documents ? t.editor.richText.pickFile : confirmLabel(Math.max(1, selected.length), mode)}
        </Button>
      </div>
    </dialog>,
    document.body,
  );
}

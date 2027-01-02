'use client';

import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { pickerFilesAction, registerAssetAction, type PickerCounts, type PickerFile } from '@/app/(editor)/t/[tenant]/asset-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { AltField } from '@/ui/AltField';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { SearchField } from '@/ui/SearchField';
import { PHONE, useMedia } from '@/ui/use-media';
import { MAX_QUERY_LENGTH } from '../entry-list-filter';
import { pasteInto, pasteOf } from '../paste-files';
import { useEditorTenant } from '../form/tenant-context';
import { uploadRefusalOf } from '../friction';
import { reportUploadRejected } from '../report-friction';
import { StatusTabs } from '../StatusTabs';
import { MAX_ALT_LENGTH } from './asset-metadata';
import { isPdfMime, isSvgMime, prepareUpload, uploadWithProgress } from '../upload';
import { takesSvg, type PickKind } from './file-kind';
import { FileThumb } from './LibraryFiles';
import { MAX_LIBRARY_PAGE } from './library-filter';
import { hashOf, identicalFile } from './identical';
import { fileMeta } from './library-format';
import { UploadQueueView } from './LibraryUpload';
import { confirmLabel, selectedLine, selectUploaded, startingAlt, toggleSelection, type PickedFile, type PickMode } from './picker-selection';
import { UploadQueue, type QueueSnapshot } from './upload-queue';

const ACCEPT: Record<PickKind, string> = { image: 'image/jpeg,image/png,image/webp', 'image-svg': 'image/jpeg,image/png,image/webp,image/svg+xml', svg: 'image/svg+xml', document: 'application/pdf' };
const EMPTY: QueueSnapshot = { items: [], signedOut: false, dropped: 0, progress: { done: 0, total: 0 }, result: null };

type Props = {
  /** One file for an image field, several for a list of images. */
  mode: PickMode;
  /** The field the files are for, named under the dialog's title. */
  fieldLabel: string;
  /** The chosen files, in the order chosen, each with this use's alt text. The dialog closes after. */
  onPick: (files: PickedFile[]) => void;
  /** Called once the dialog has closed and its exit has run, whether or not anything was chosen. */
  onClose: () => void;
  /**
   * What is listed and taken: images (the default), images and SVGs for an image field with `svg`, SVGs alone
   * in an SVG's place, or PDFs, for a link in a rich-text field with `documents` (LB-32). The server refuses
   * the last three for a module whose fields don't take them.
   */
  kind?: PickKind;
  /** The alt text this use already has (replacing an image): the pane starts from it, else from the file's default. */
  currentAlt?: string;
  /** The file is chosen to stand in another's place, which this one is: it isn't listed, and no alt text is asked for (each use keeps its own). */
  inPlaceOf?: string;
  /**
   * The control that opened the picker, which takes the focus back as it closes. Safari does not
   * focus a button that is clicked, so the focused element alone may be the page; it is the fallback.
   */
  returnFocus?: RefObject<HTMLElement | null>;
};

type Tab = 'all' | 'unused' | 'missing-alt';

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

/**
 * The library in pick mode (Phase C, M2; docs-1.0:docs/plans/media-library.md sections 6.3 and 6.4):
 * a wide `ui/Dialog`, full screen below 768 px, titled for its mode and naming the field. It lists
 * the tenant's images, newest first, 60 at a time, under counted tabs („Allar“, „Ónotaðar“ and, for
 * images, „Vantar alt-texta“) and a search (`pickerFilesAction`). The files are a listbox, one tab
 * stop: the arrow keys, Home and End move, a click or Space selects (in 'many' in the order chosen,
 * which is the order the form receives them in), Enter confirms; the count is announced politely.
 *
 * Beside the files, a pane shows the image in focus (the card last clicked, or moved to with the
 * keys, if it is selected, else the last selected; a click on a selected image not in the pane brings it there, without changing the
 * selection or its order, and a second click lets it go), whole, with its alt text: this use's, which starts from the field's own (when
 * replacing an image) or else the file's default, and is kept per file. What is typed there goes
 * to the form with the file, and nowhere else: the file's default alt text is never written from
 * here, and „Hætta við“, Escape or the close button change nothing.
 *
 * Below 768 px the files fill the screen. Once something is chosen, a bar at the bottom says what,
 * beside the confirm button: choosing needs no more. Tapping the bar opens the pane as a second step
 * over the files, which stay as they were under it; Escape, or a phone's back gesture, comes back.
 * Documents are rows with their whole names, and have no pane.
 *
 * The dialog can upload too, through the library's queue: files that arrive come selected, in the
 * order they were chosen, and the list shows them first. A picture pasted while the dialog is open is
 * uploaded the same way, unless the paste was aimed at its search or alt text (`paste-files.ts`). Focus goes back to the control that opened
 * it as it closes, and `onClose` is called once its exit has run.
 */
export function LibraryPicker({ mode, fieldLabel, onPick, onClose, kind = 'image', currentAlt = '', inPlaceOf, returnFocus }: Props) {
  const documents = kind === 'document';
  const tenant = useEditorTenant();
  const uid = useId();
  const list = useRef<HTMLUListElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  // The control that opened the picker takes the focus back as it closes.
  const [focused] = useState(() => ({ current: document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null }));
  const opener = returnFocus ?? focused;
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [files, setFiles] = useState<PickerFile[] | null>(null);
  const [counts, setCounts] = useState<PickerCounts | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [failure, setFailure] = useState<'auth' | 'error' | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  // The selection as it was before its last change: a badge whose number changed slides to it.
  const [marked, setMarked] = useState<{ now: string[]; before: string[] }>({ now: selected, before: [] });
  if (marked.now !== selected) setMarked({ now: selected, before: marked.now });
  const [current, setCurrent] = useState(0);
  const [snapshot, setSnapshot] = useState(EMPTY);
  /** This use's alt text, per file, as typed in the pane. A file not here starts from `startingAlt`. */
  const [alts, setAlts] = useState<ReadonlyMap<string, string>>(new Map());
  /** On a phone, the chosen image's details are a second step over the files. */
  const [detailsAsked, setDetailsAsked] = useState(false);
  const phone = useMedia(PHONE);
  const detailsOpen = useRef(false);
  const chosenBar = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  /** The card the editor last clicked, or moved to or ticked with the keys: the pane shows it while it is selected. */
  const [touched, setTouched] = useState<string | null>(null);
  /** Every file seen, for its default alt text and its preview once it has left the view (another search). */
  const known = useRef(new Map<string, PickerFile>());

  useEffect(() => {
    let live = true;
    setFailure(null);
    pickerFilesAction(tenant.slug, query, page, kind, tab === 'all' ? null : tab)
      .then((result) => {
        if (!live) return;
        if (!result.ok) {
          setFailure(result.code === 'auth' ? 'auth' : 'error');
          return;
        }
        for (const f of result.files) known.current.set(f.id, f);
        setFiles(result.files.filter((f) => f.id !== inPlaceOf));
        setHasMore(result.hasMore);
        setCounts(result.counts ?? null);
      })
      .catch(() => live && setFailure('error'));
    return () => {
      live = false;
    };
  }, [tenant.slug, query, page, reload, kind, tab]);

  // Uploads inside the dialog (plan section 6.2's queue). Each registered file is remembered by the
  // File it came from, so the batch's files can be selected in the order they were chosen.
  const queue = useRef<UploadQueue | null>(null);
  const chosen = useRef<File[]>([]);
  const fileOfPath = useRef(new Map<string, File>());
  const idOfFile = useRef(new Map<File, string>());
  /** The default alt text each upload's registration answered: a file can be chosen before a list that has it is read. */
  const registeredAlt = useRef(new Map<string, string | null>());
  const defaultAltOf = (id: string): string | null => {
    const file = known.current.get(id);
    return file ? file.defaultAlt : (registeredAlt.current.get(id) ?? null);
  };
  const arrived = useRef(() => {});
  arrived.current = () => {
    const ids = chosen.current.flatMap((f) => (idOfFile.current.has(f) ? [idOfFile.current.get(f)!] : []));
    chosen.current = chosen.current.filter((f) => !idOfFile.current.has(f));
    idOfFile.current.clear();
    if (detailsOpen.current) {
      // The editor has gone on to another image's details: it stays, and so do the search and the tab.
      // Among several the new files join the choice; a single choice made since the upload stands.
      if (mode === 'many') setSelected((s) => selectUploaded(s, ids, mode));
      setReload((n) => n + 1);
      return;
    }
    setSelected((s) => selectUploaded(s, ids, mode));
    // The pane shows the newest arrival.
    setTouched(null);
    // The new files are the newest: the first page of every file, without a search, shows them.
    setDraft('');
    setQuery('');
    setTab('all');
    setPage(1);
    setCurrent(0);
    setReload((n) => n + 1);
  };
  const getQueue = (): UploadQueue => {
    if (queue.current === null) {
      const client = createBrowserEditorClient();
      queue.current = new UploadQueue({
        prepare: (file) => {
          // A document picker takes PDFs only, an SVG's place SVGs only; an image picker, images only.
          const stray = (documents && !isPdfMime(file.type)) || (kind === 'svg' && !isSvgMime(file.type));
          const prepared = stray ? ({ ok: false, reason: 'type' } as const) : prepareUpload(file, tenant.id, documents, takesSvg(kind));
          if (prepared.ok) fileOfPath.current.set(prepared.path, file);
          else reportUploadRejected(uploadRefusalOf(file, prepared.reason));
          return prepared;
        },
        upload: (path, file, onProgress) => uploadWithProgress(client, path, file, onProgress),
        register: async (prepared) => {
          const result = await registerAssetAction(tenant.slug, prepared.assetId, prepared.path, prepared.filename, prepared.name);
          const file = fileOfPath.current.get(prepared.path);
          if (result.ok) registeredAlt.current.set(result.assetId, result.defaultAlt);
          if (result.ok && file) idOfFile.current.set(file, result.assetId);
          return result;
        },
        hash: hashOf,
        identical: async (hash) => {
          const file = await identicalFile(client, tenant.id, hash, documents ? 'document' : 'image');
          if (file) known.current.set(file.id, file);
          return file;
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

  // A picture pasted while the picker is open (MD-08). The dialog is modal, so the focus is inside it
  // or nowhere. The search holds the focus as the picker opens, so a clipboard with a picture and no
  // text is taken there too; a paste of text into the search, and any paste into the alt text, is the
  // text's.
  const pasted = useRef(upload);
  pasted.current = upload;
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const files = pasteOf(event)?.files ?? pasteInto(event, document.getElementById(`${uid}-search`));
      if (!files) return;
      event.preventDefault();
      pasted.current(files);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [uid]);

  /** The file as the form receives it; an image the pane showed carries the alt text it left. */
  const picked = (id: string): PickedFile => {
    const file = known.current.get(id);
    const base: PickedFile = { id, defaultAlt: defaultAltOf(id), ...(documents && file ? { filename: file.filename } : {}) };
    if (documents) return base;
    // With the file's own caption where it has one: an image put into a text starts from it (MD-06).
    return { ...base, alt: altOf(id), ...(file?.caption ? { caption: file.caption } : {}) };
  };

  const confirm = (ids: readonly string[], close: () => void) => {
    if (ids.length === 0) return;
    onPick(ids.map(picked));
    close();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (draft.trim() !== query) setFiles(null);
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

  const choose = (next: Tab) => {
    // The old tab's files never stand under the new tab's name.
    if (next !== tab) setFiles(null);
    setTab(next);
    setPage(1);
    setCurrent(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>, close: () => void) => {
    const cards = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    const from = cards.indexOf(event.target as HTMLElement);
    const id = files?.[from]?.id;
    if (from === -1 || id === undefined) return;
    if (event.key === ' ') {
      event.preventDefault();
      setTouched(id);
      setSelected((s) => toggleSelection(s, id, mode));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      confirm(mode === 'one' || selected.length === 0 ? [id] : selected, close);
      return;
    }
    // The cards in the first row share its top: that many make a row.
    const columns = Math.max(1, cards.filter((c) => c.offsetTop === cards[0]!.offsetTop).length);
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, ArrowUp: from - columns, ArrowDown: from + columns, Home: 0, End: cards.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const target = to >= 0 && to < cards.length ? to : from;
    setCurrent(target);
    // Moved to with the keys, a selected image comes into the pane.
    const moved = files?.[target]?.id;
    if (moved !== undefined) setTouched(moved);
    cards[target]?.focus();
  };

  const many = mode === 'many';
  const showQueue = snapshot.items.length > 0 || snapshot.result !== null || snapshot.dropped > 0 || snapshot.signedOut;
  const focusable = files === null ? 0 : Math.min(current, Math.max(0, files.length - 1));
  // The last one the list has read: an upload that the search in force leaves out is chosen, but not yet seen.
  const paneId = touched !== null && selected.includes(touched) ? touched : (selected.filter((id) => known.current.has(id)).at(-1) ?? null);
  const paneFile = paneId === null ? null : (known.current.get(paneId) ?? null);
  const inDetails = phone && detailsAsked && paneFile !== null;
  detailsOpen.current = inDetails;
  /** This use's alt text for a chosen image: as typed here, else as it starts. */
  const altOf = (id: string) => alts.get(id) ?? startingAlt({ defaultAlt: defaultAltOf(id) }, currentAlt);
  const withoutAlt = documents || inPlaceOf !== undefined ? 0 : selected.filter((id) => altOf(id).trim() === '').length;

  // Back from the details, the bar that opened them takes the focus.
  const wasInDetails = useRef(false);
  useEffect(() => {
    if (wasInDetails.current && !inDetails) {
      setDetailsAsked(false);
      // A window made wider has no bar.
      (chosenBar.current ?? confirmButton.current)?.focus();
    }
    wasInDetails.current = inDetails;
  }, [inDetails]);

  const tabs = (
    [
      ['all', t.entries.filter.all, counts?.all],
      ['unused', t.library.filter.unused, counts?.unused],
      ...(documents ? [] : [['missing-alt', t.library.filter.missingAlt, counts?.['missing-alt']] as const]),
    ] as const
  ).map(([key, label, count]) => ({ key, label, count: count ?? null, current: tab === key, onSelect: () => choose(key) }));

  const grid = (close: () => void) => {
    if (failure === 'auth') {
      return (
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
    }
    if (failure === 'error') {
      return (
        <Notice as="div" tone="error" role="alert">
          {t.picker.loadError}
          <div className="note-acts">
            <Button size="sm" onClick={() => setReload((n) => n + 1)}>
              {t.editor.retry}
            </Button>
          </div>
        </Notice>
      );
    }
    if (files === null) return null;
    if (files.length === 0) {
      return query || tab !== 'all' ? (
        <div className="empty">
          <p>{t.library.none}</p>
          <Button
            variant="quiet"
            onClick={() => {
              clearSearch();
              choose('all');
            }}
          >
            {t.entries.filter.clear}
          </Button>
        </div>
      ) : (
        <div className="empty">
          <p>{documents ? t.editor.richText.noFiles : t.picker.empty}</p>
        </div>
      );
    }
    return (
      <>
        <ul
          ref={list}
          role="listbox"
          aria-labelledby={`${uid}-files`}
          aria-multiselectable={many || undefined}
          className={documents ? 'picker-rows' : 'lib-grid picker-grid'}
          data-testid="picker-grid"
          onKeyDown={(e) => onKeyDown(e, close)}
        >
          {files.map((f, i) => {
            const position = selected.indexOf(f.id);
            const before = marked.before.indexOf(f.id);
            const mark =
              position === -1 ? null : (
                <span className="picker-mark" aria-hidden="true">
                  {many ? (
                    <span key={position} className={before !== -1 && before !== position ? 'picker-n picker-n-moved' : 'picker-n'}>
                      {position + 1}
                    </span>
                  ) : (
                    <Icon name="check" />
                  )}
                </span>
              );
            return (
              <li
                key={f.id}
                role="option"
                aria-selected={position !== -1}
                aria-label={f.defaultAlt?.trim() ? `${f.filename}, ${f.defaultAlt}` : f.filename}
                tabIndex={i === focusable ? 0 : -1}
                data-file-id={f.id}
                className={documents ? 'picker-row' : 'lib-card picker-card'}
                onFocus={() => setCurrent(i)}
                onClick={() => {
                  setCurrent(i);
                  setTouched(f.id);
                  // A selected image not in the pane comes into it, its place in the order kept, so its
                  // alt text can be edited again; a second click lets it go.
                  if (position !== -1 && f.id !== paneId) return;
                  setSelected((s) => toggleSelection(s, f.id, mode));
                }}
                onDoubleClick={() => mode === 'one' && confirm([f.id], close)}
              >
                {documents ? (
                  <>
                    <span className="icon-tile">
                      <Icon name="file" size={20} />
                    </span>
                    {/* The whole name, however long: it is all that tells one document from another. */}
                    <span className="picker-row-text">
                      <span className="picker-row-name">{f.filename}</span>
                      <span className="lib-meta mono">{fileMeta(f)}</span>
                    </span>
                    {mark}
                  </>
                ) : (
                  <>
                    <FileThumb file={{ id: f.id, kind: 'image', thumbUrl: f.thumbUrl }}>{mark}</FileThumb>
                    <span className="lib-name">{f.filename}</span>
                    <span className="lib-meta mono">{fileMeta(f)}</span>
                  </>
                )}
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
  };

  const pane = () => {
    if (documents) return null;
    if (paneFile === null) {
      return (
        <aside className="picker-pane" aria-label={t.picker.pane} data-testid="picker-pane">
          <div className="picker-none">
            <span className="icon-tile">
              <Icon name="images" size={20} />
            </span>
            <p className="picker-none-drag">{t.picker.paneEmpty}</p>
            <p className="picker-none-touch">{t.picker.paneEmptyTouch}</p>
          </div>
        </aside>
      );
    }
    const value = altOf(paneFile.id);
    // A file uploaded meanwhile is chosen at once, but seen only once the list has read it.
    const steps = selected.filter((id) => known.current.has(id));
    const at = steps.indexOf(paneFile.id);
    return (
      <aside className="picker-pane" aria-label={t.picker.pane} data-step={inDetails || undefined} data-testid="picker-pane">
        {many && steps.length > 1 ? (
          // A phone's second step shows one image: the way to the others chosen, in their order.
          <div className="picker-step">
            <button type="button" className="icbtn" aria-label={t.editor.gallery.previous} disabled={at === 0} onClick={() => setTouched(steps[at - 1]!)}>
              <Icon name="chevronLeft" />
            </button>
            <span className="num" aria-live="polite">
              {at + 1} / {steps.length}
            </span>
            <button type="button" className="icbtn" aria-label={t.editor.gallery.next} disabled={at === steps.length - 1} onClick={() => setTouched(steps[at + 1]!)}>
              <Icon name="chevronRight" />
            </button>
          </div>
        ) : null}
        <FileThumb key={paneFile.id} file={{ id: paneFile.id, kind: 'image', thumbUrl: paneFile.thumbUrl }} />
        <div className="picker-pane-file">
          <span className="picker-pane-name" data-testid="picker-pane-name">
            {paneFile.filename}
          </span>
          <span className="lib-meta">{fileMeta(paneFile)}</span>
        </div>
        {inPlaceOf === undefined ? (
          <AltField
            id={`${uid}-alt`}
            about={paneFile.id}
            value={value}
            fromLibrary={!alts.has(paneFile.id) && currentAlt.trim() === ''}
            maxLength={MAX_ALT_LENGTH}
            testId="picker-alt"
            onChange={(next) => setAlts((m) => new Map(m).set(paneFile.id, next))}
          />
        ) : null}
      </aside>
    );
  };

  const openDetails = () => {
    // The image shown stays the one shown, whatever is chosen after it (an upload that finishes).
    if (paneId !== null) setTouched(paneId);
    setDetailsAsked(true);
  };

  /** What is chosen, beside the confirm button on a phone: an image's is the way to its details. */
  const chosenOnPhone = () => {
    if (paneFile === null || inDetails) return null;
    if (documents) {
      return (
        <div className="picker-chosen">
          <span className="picker-chosen-name">{paneFile.filename}</span>
        </div>
      );
    }
    return (
      <button ref={chosenBar} type="button" className="picker-chosen picker-chosen-open" data-testid="picker-chosen" onClick={openDetails}>
        {paneFile.thumbUrl ? <img src={paneFile.thumbUrl} alt="" /> : <Icon name="images" size={20} />}
        <span className="picker-chosen-text">
          <span className="picker-chosen-name">{selected.length > 1 ? selectedLine(selected.length) : paneFile.filename}</span>
          {withoutAlt > 0 ? (
            <span className="alt-none">
              <Icon name="warning" />
              {selected.length > 1 ? t.editor.gallery.altMissing.replace('{n}', String(withoutAlt)) : t.editor.image.altMissing}
            </span>
          ) : inPlaceOf === undefined ? (
            <span className="help">{t.editor.alt.label}</span>
          ) : null}
        </span>
        <span className="sr-only">{t.editor.image.detailsShort}</span>
        <Icon name="chevronRight" />
      </button>
    );
  };

  return (
    <Dialog
      title={documents ? t.editor.richText.pickFile : many ? t.picker.titleMany : t.picker.titleOne}
      sub={fieldLabel}
      shape="collection"
      className={documents ? 'dlg-picker dlg-picker-docs' : 'dlg-picker'}
      back={inDetails ? { label: t.library.title, onBack: () => setDetailsAsked(false) } : undefined}
      onClosed={onClose}
      returnFocus={opener}
      testId="library-picker"
    >
      {(close) => (
        <div
          className="picker-in"
          onDragOver={(e) => {
            if (hasFiles(e)) e.preventDefault();
          }}
          onDrop={(e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            upload(e.dataTransfer.files);
          }}
        >
          <div className="picker-stage">
            {/* Under the details of a phone's second step the files stay as they were: the search, the
                tab, the choices and the place scrolled to. */}
            <div className="list-bar picker-tools" inert={inDetails}>
              <StatusTabs label={t.library.filter.label} tabs={tabs} />
              <form role="search" aria-label={t.entries.filter.label} className="list-find" onSubmit={submit}>
                <SearchField
                  id={`${uid}-search`}
                  label={t.library.search}
                  placeholder={t.library.searchShort}
                  maxLength={MAX_QUERY_LENGTH}
                  value={draft}
                  data-autofocus="pointer"
                  onChange={(e) => setDraft(e.target.value)}
                />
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
              <Button className="picker-upload" onClick={() => uploadInput.current?.click()}>
                <Icon name="upload" />
                <span>{t.library.upload}</span>
              </Button>
            </div>
            {showQueue ? (
              <div className="picker-queue" inert={inDetails}>
                <UploadQueueView
                  snapshot={snapshot}
                  queue={getQueue}
                  taken={{ documents, svg: kind === 'svg' ? 'only' : takesSvg(kind) }}
                  // The file there is, taken as an uploaded one would have been.
                  // The very file whose place is taken can't take it.
                  existing={(file, key) => file.id === inPlaceOf ? null : (
                    <Button
                      size="sm"
                      aria-label={`${t.upload.use}: ${file.filename}`}
                      onClick={() => {
                        getQueue().remove(key);
                        setSelected((s) => selectUploaded(s, [file.id], mode));
                        setTouched(file.id);
                      }}
                    >
                      {t.upload.use}
                    </Button>
                  )}
                />
              </div>
            ) : null}
            <div className={documents ? 'picker-main' : 'picker-main with-pane'}>
              <div className="picker-body" inert={inDetails}>
                <span id={`${uid}-files`} className="sr-only">
                  {documents ? t.editor.richText.pickFile : many ? t.picker.titleMany : t.picker.titleOne}
                </span>
                {grid(close)}
              </div>
              {pane()}
            </div>
          </div>
          <div className="picker-foot" data-empty={selected.length === 0 || undefined}>
            {/* Not role="status": the form's save status is the page's one status region. */}
            <p aria-live="polite" className="help tabular-nums" data-testid="picker-count">
              {many && selected.length > 0 ? selectedLine(selected.length) : ''}
            </p>
            {phone ? chosenOnPhone() : null}
            <Button className="picker-cancel" onClick={close}>
              {t.trash.cancel}
            </Button>
            <Button ref={confirmButton} variant="ink" data-testid="picker-confirm" disabled={selected.length === 0} onClick={() => confirm(selected, close)}>
              {documents ? t.editor.richText.pickFile : confirmLabel(Math.max(1, selected.length), mode)}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

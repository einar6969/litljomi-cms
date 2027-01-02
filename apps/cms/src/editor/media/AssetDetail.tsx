'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { assetPreviewAction, renameAssetAction, restoreAssetDetailsAction, saveAssetDetailsAction } from '@/app/(editor)/t/[tenant]/asset-actions';
import { isSvgMime, MAX_NAME_LENGTH } from '@/editor/upload';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { AltMissing } from '@/ui/AltMissing';
import { Button } from '@/ui/Button';
import { Field, fieldHelpId } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { LostText, useLostPaste } from '@/ui/LostText';
import { Notice as NoticeBox } from '@/ui/Notice';
import { StatusBadge, type BadgeTone } from '@/ui/StatusBadge';
import { MAX_ALT_LENGTH, MAX_CAPTION_LENGTH, MAX_CREDIT_LENGTH, type AssetDetails, type AssetDetailsChange } from './asset-metadata';
import type { FocalPoint } from './focal-point';
import { SvgPreview } from './asset-view';
import { FocalPointPicker } from './FocalPointPicker';
import type { StatusSummary } from '../overview';
import { readEntriesProof, readFilePublication } from './publication-reads';
import { DETAILS_SAVED_EVENT, lineWaits, saveLine, usagePill, type Line, type PublicationRow } from './publication-state';
import { SavedLine } from './SavedLine';
import { afterConflict, afterRestore, afterSave, breaks, canUndo, restoreOf, startChain, type DetailField, type Details, type UndoChain } from './undo-chain';
import { usePolled } from './use-polled';
import { TrashAsset } from './TrashAsset';
import { ReplaceButton } from './ReplaceButton';
import { formatBytes, kindLabel } from './library-format';

/** The file as the panel shows it, read from `api.asset_list` under the editor's session. */
export type AssetFile = {
  id: string;
  /** The name the editors see: the one the file was given, else its own. */
  filename: string;
  /** The file's own name, which its address on the site ends with. */
  ownName: string;
  /** A PDF's pages, and whether it holds text; null where that isn't known (files from before it was read), and for an image. */
  pages: number | null;
  hasText: boolean | null;
  mime: string;
  /** Null for a PDF (LB-32). */
  width: number | null;
  height: number | null;
  bytes: number;
  createdAt: string;
  /** The upload date in Icelandic, formatted on the server (a browser may lack Icelandic locale data). */
  uploaded: string;
  focal: FocalPoint | null;
  defaultAlt: string | null;
  caption: string | null;
  credit: string | null;
};

/**
 * One entry that uses the file (`api.asset_usage`): `live` when its published revision does (the
 * publish note), `draft` when its draft does (what „Skipta um skrá“ changes), `state` the pill as the page read it, which says "Á vefnum" only for a publish proven
 * live (§7.4) and „Á leiðinni“ while a change of the file's is on its way (`usagePill`).
 */
export type AssetUse = { entryId: string; href: string; title: string | null; typeLabel: string | null; live: boolean; draft?: boolean; state: { label: string; tone: BadgeTone } };

type Props = {
  file: AssetFile;
  /**
   * A signed URL of the file's thumbnail in `media-private` (§5.6), valid for 600 seconds, or null
   * when the file has none yet: the preview is then asked for (`assetPreviewAction`), which makes it.
   */
  url: string | null;
  usage: AssetUse[];
  /** The route that signs the original and sends the browser to it (assets/[assetId]/original). */
  originalHref: string;
  /** In the library: the library's URL without this file. The panel then takes focus and can be closed. */
  closeHref?: string;
  /**
   * The tenant and the library's URL, for „Eyða" (H2): the file goes to the trash and the editor to
   * the library. Without them the panel offers no „Eyða".
   */
  trash?: { tenantSlug: string; libraryHref: string };
  /** Inside a bottom sheet (below 1024 px, `AssetSheet`): the sheet has the heading and the close button. */
  sheet?: boolean;
  /**
   * Whether the tenant's automatic releases are on (switch `shared_releases`, read once by the page:
   * editor/server/feature-switch.ts). A changed file then reaches the site by itself, within minutes,
   * and the note says so; off, or when the switch could not be read, it says the next publish.
   */
  autoReleases: boolean;
  /** The file's tenant: the panel reads where its changes are (`api.asset_publication`) as it. */
  tenantId?: string;
  /**
   * The file's row of `api.asset_publication` as the page read it, before the file itself: its details
   * version (where the undo's chain starts) and whether anything on the site uses it. Undefined when it
   * could not be read: the panel then offers no undo until a save, and claims nothing of the site.
   */
  publication?: PublicationRow;
  /** Whether the tenant's switch `asset_undo` is on (read once by the page; an error is off). */
  undo?: boolean;
};

type Notice = 'updateError' | 'previewError' | 'auth' | 'conflict' | 'rereadError';

const messages: Record<Exclude<Notice, 'auth'>, string> = {
  updateError: t.editor.image.updateError,
  previewError: t.editor.image.previewError,
  conflict: t.library.undo.conflict,
  rereadError: t.picker.loadError,
};

/** A preview that fails to load (an expired signed URL) is signed again at most this many times. */
const MAX_PREVIEW_RESIGNS = 3;

const ID = 'asset';

type Texts = { alt: string; caption: string; credit: string };
type TextField = keyof Texts;
const TEXT_FIELDS: readonly TextField[] = ['alt', 'caption', 'credit'];
const textsOf = (d: Details): Texts => ({ alt: d.alt ?? '', caption: d.caption ?? '', credit: d.credit ?? '' });
const orNull = (s: string) => (s === '' ? null : s);
const detailsOf = (file: AssetFile): Details => ({ focal: file.focal, alt: file.defaultAlt, caption: file.caption, credit: file.credit });
/** The fields a save wrote, by the panel's names. */
const writtenOf = (d: Partial<AssetDetails>): Partial<Details> => ({
  ...(d.focal !== undefined ? { focal: d.focal } : {}),
  ...(d.defaultAlt !== undefined ? { alt: d.defaultAlt } : {}),
  ...(d.caption !== undefined ? { caption: d.caption } : {}),
  ...(d.credit !== undefined ? { credit: d.credit } : {}),
});
const toStored = (d: Details): AssetDetails => ({ focal: d.focal, defaultAlt: d.alt, caption: d.caption, credit: d.credit });
const CHANGE_KEY: Record<TextField, 'defaultAlt' | 'caption' | 'credit'> = { alt: 'defaultAlt', caption: 'caption', credit: 'credit' };

/** What the panel's reads hold: the file's state, and its entries' when one was read (else the page's pills stand). */
type Reading = { row: PublicationRow | undefined; proof: StatusSummary | undefined };

/** Whether a key press belongs to a text the editor is typing in, where Escape must not close the panel. */
const inTextField = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * One file's details (docs-1.0:docs/plans/media-library.md section 6.1; spec §5.6): its thumbnail with the
 * focal point picker, its type, size, dimensions and upload date, a link to its original, its name (MD-07:
 * `renameAssetAction`, the CMS's alone), its default alt text, caption and credit saved together with one button, and the entries that use it,
 * and „Eyða" (H2: into the trash, refused while the file is in use). The focal point is saved on its
 * own. Both save through `saveAssetDetailsAction` (`api.save_asset_detail_fields`), which returns the version
 * the save produced. Alt text per use is edited in each entry's image field and is what the site
 * receives. A file the site shows says that a changed caption, credit or focal point reaches the site
 * at the next publish, or within minutes when the tenant's automatic releases are on (`autoReleases`).
 *
 * **Stage 6.** After a save, a quiet line says „Vistað“ and, where the automatic releases are on and
 * the site shows the file, where the change is (Direction I): on its way, on the site at a time, or not
 * seen there five minutes after the change; „Notkun“ shows each entry's state beside it. The panel reads
 * the state again while it waits (`usePolled`), and claims nothing it has not read (publication-state.ts).
 * Where the switch `asset_undo` is on, each field a save changed has „Afturkalla“ beside its label (the
 * focal point's under the image), until that field changes again or the panel closes: an undo puts back
 * that field alone, only while the file is still at the version this panel last made (undo-chain.ts).
 *
 * In the library (`closeHref`) it is the panel beside the files: it takes focus on its heading when
 * it opens, and its close link, or Escape outside a text field, goes back to the files. On the
 * file's own page it is the page's content.
 */
export function AssetDetail({ file, url: initialUrl, usage, originalHref, closeHref, trash, sheet = false, autoReleases, tenantId, publication, undo = false }: Props) {
  const [url, setUrl] = useState(initialUrl);
  const isDocument = file.mime === 'application/pdf';
  const isSvg = isSvgMime(file.mime);
  const [resigns, setResigns] = useState(0);
  const [chain, setChain] = useState<UndoChain>(() => startChain(publication?.version ?? null, detailsOf(file)));
  // The chain as the latest save, undo or read left it, for handlers that finish after a render.
  const chainRef = useRef(chain);
  const commit = (next: (c: UndoChain) => UndoChain) => {
    chainRef.current = next(chainRef.current);
    setChain(chainRef.current);
  };
  const [texts, setTexts] = useState(() => textsOf(detailsOf(file)));
  // The file's name (MD-07) is the CMS's alone: no version, no release and no undo go with it.
  const [name, setName] = useState({ saved: file.filename, typed: file.filename });
  const router = useRouter();
  // Saves and undos in flight: no undo is offered while any is.
  const [inFlight, setInFlight] = useState(0);
  const busy = inFlight > 0;
  // Raised by every save and undo: a read of the file begun before one is not applied after it.
  const sequence = useRef(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  // This panel's last save or undo, which the line speaks of; `run` restarts the reads after each.
  const [last, setLast] = useState<{ version: number | null; undone: boolean } | null>(null);
  const [run, setRun] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const close = useRef<HTMLAnchorElement>(null);
  const focus = useRef<HTMLDivElement>(null);
  const saved = textsOf(chain.saved);
  const focal = chain.saved.focal;
  const tracked = publication?.tracked ?? false;
  const liveIds = usage.filter((u) => u.live).map((u) => u.entryId);

  // The line last shown: a read that no longer counts the change as recent claims nothing new.
  const shownLine = useRef<Line | null>(null);
  const lineOf = (row: PublicationRow | undefined): Line | null =>
    last === null ? null : saveLine(last.version, row, { enabled: autoReleases && tenantId !== undefined, tracked, last: shownLine.current });
  const initialReading = useMemo<Reading>(() => ({ row: publication, proof: undefined }), [publication]);
  const { value: reading } = usePolled<Reading>(
    async () => {
      const client = createBrowserEditorClient();
      const [rows, proof] = await Promise.all([
        readFilePublication(client, tenantId!, file.id),
        liveIds.length > 0 ? readEntriesProof(client, tenantId!, liveIds) : Promise.resolve(undefined),
      ]);
      return { row: rows[0], proof };
    },
    {
      run,
      initial: initialReading,
      pace: (value) => {
        const line = lineOf(value.row);
        return line === null || !lineWaits(line) ? false : line.kind === 'late' ? 'seldom' : 'soon';
      },
    },
  );
  const line = lineOf(reading.row);
  shownLine.current = line;
  // Until a read of this save's version answers, the file's change is on its way for every use.
  const fileState: PublicationRow | undefined =
    line?.kind === 'pending' && last !== null && (reading.row === undefined || reading.row.version < (last.version ?? 0))
      ? { version: last.version ?? 0, tracked: true, state: 'pending', changed_at: null, read_at: null, confirmed_at: null }
      : reading.row;
  const pillOf = (use: AssetUse) =>
    !autoReleases || tenantId === undefined
      ? use.state
      : reading.proof !== undefined
      ? usagePill({ entry_id: use.entryId, in_published: use.live }, fileState, { ok: true, value: reading.proof })
      : use.live && fileState !== undefined && fileState.tracked && (fileState.state === 'pending' || fileState.state === 'problem') && fileState.read_at === null
        ? usagePill({ entry_id: use.entryId, in_published: true }, fileState, { ok: false, code: 'unread' })
        : use.state;

  useEffect(() => {
    if (closeHref && !sheet) heading.current?.focus();
  }, [file.id]);

  useEffect(() => {
    if (!closeHref || sheet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || inTextField(event.target)) return;
      close.current?.click();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [closeHref]);

  const told = () => {
    // Where the line can say no more than „Vistað“, nothing is read.
    if (autoReleases && tenantId !== undefined) setRun((n) => n + 1);
    window.dispatchEvent(new CustomEvent(DETAILS_SAVED_EVENT, { detail: { assetId: file.id } }));
  };

  /** Saves what changed; a save that fails keeps what was typed and says why. */
  const save = async (change: AssetDetailsChange) => {
    setInFlight((n) => n + 1);
    sequence.current += 1;
    try {
      const result = await saveAssetDetailsAction(file.id, change);
      sequence.current += 1;
      if (result.ok) {
        const written = writtenOf(result.saved);
        // A field this save did not send keeps what is shown or being typed in it.
        setTexts((typed) => ({ ...typed, ...Object.fromEntries(TEXT_FIELDS.filter((f) => f in written).map((f) => [f, written[f] ?? ''])) }));
        const broken = breaks(chainRef.current, result.version);
        commit((c) => afterSave(c, { version: result.version, written }));
        setNotice(null);
        // The file's own alt text is on no site, so nothing of it is waited for: the line is the save alone,
        // or what an earlier save of this panel's still waits for.
        const shown = Object.keys(written).some((f) => f !== 'alt');
        setLast((l) => ({ version: shown ? result.version : (l?.version ?? null), undone: false }));
        told();
        // Someone else saved in between (or nothing changed): what the panel holds of the other fields may
        // be older than the file, so it reads the file again before anything can be undone.
        if (broken) await reread();
      } else setNotice(result.code === 'auth' ? 'auth' : 'updateError');
    } catch {
      setNotice('updateError');
    } finally {
      setInFlight((n) => n - 1);
    }
  };

  const saveFocal = (next: FocalPoint | null) => save({ focal: next });

  const next: Texts = { alt: texts.alt.trim(), caption: texts.caption.trim(), credit: texts.credit.trim() };
  // Compared with the stored value trimmed, as the typed one is: stored whitespace alone is no change.
  const changedTexts = TEXT_FIELDS.filter((f) => next[f] !== saved[f].trim());
  const saveTexts = () => save(Object.fromEntries(changedTexts.map((f) => [CHANGE_KEY[f], orNull(next[f])])) as AssetDetailsChange);

  const nameChanged = name.typed.trim() !== name.saved;

  /** Renames the file; the files beside the panel are read again, to show it. `alone`: no text is saved after it. */
  const rename = async (alone: boolean) => {
    const sent = name.typed;
    setInFlight((n) => n + 1);
    try {
      const result = await renameAssetAction(file.id, sent);
      if (result.ok) {
        // What was typed on while the name was on its way stays.
        setName((n) => ({ saved: result.name, typed: n.typed === sent ? result.name : n.typed }));
        setNotice(null);
        // The line is this save's, said once all of it is saved; a change of the details still on its way
        // to the site keeps its place in it.
        if (alone) setLast((l) => ({ version: l?.version ?? null, undone: false }));
        router.refresh();
      } else setNotice(result.code === 'auth' ? 'auth' : 'updateError');
      return result.ok;
    } catch {
      setNotice('updateError');
      return false;
    } finally {
      setInFlight((n) => n - 1);
    }
  };

  const saveForm = async () => {
    if (nameChanged && !(await rename(changedTexts.length === 0))) return;
    if (changedTexts.length > 0) await saveTexts();
  };

  /**
   * Reads the file again after a broken chain or a refused undo: its version first, so the chain can only
   * be older than the values. A read begun before a later save or undo is not applied (`sequence`); one
   * that fails says so, and nothing can be undone until the next save starts a chain.
   */
  const reread = async () => {
    if (tenantId === undefined) return;
    const begun = sequence.current;
    const before = textsOf(chainRef.current.saved);
    try {
      const client = createBrowserEditorClient();
      const [row] = await readFilePublication(client, tenantId, file.id);
      const { data, error } = await client.from('asset_list').select('focal_x, focal_y, default_alt, caption, credit').eq('id', file.id).eq('tenant_id', tenantId).maybeSingle();
      if (error || !data || row === undefined) throw new Error('unread');
      if (sequence.current !== begun) return;
      const d = data as { focal_x: number | null; focal_y: number | null; default_alt: string | null; caption: string | null; credit: string | null };
      const values: Details = { focal: d.focal_x !== null && d.focal_y !== null ? { x: d.focal_x, y: d.focal_y } : null, alt: d.default_alt, caption: d.caption, credit: d.credit };
      commit(() => startChain(row.version, values));
      // What the editor is typing in a field stays; the others show what is stored now.
      setTexts((typed) => {
        const now = textsOf(values);
        return Object.fromEntries(TEXT_FIELDS.map((f) => [f, typed[f].trim() !== before[f] ? typed[f] : now[f]])) as Texts;
      });
    } catch {
      // A refused undo's notice says more, and stays.
      if (sequence.current === begun) setNotice((n) => (n === 'conflict' ? n : 'rereadError'));
    }
  };

  const undoField = async (field: DetailField) => {
    const restore = restoreOf(chainRef.current, field);
    if (restore === null || busy) return;
    setInFlight((n) => n + 1);
    sequence.current += 1;
    try {
      const result = await restoreAssetDetailsAction(file.id, restore.expectedVersion, toStored(restore.values));
      sequence.current += 1;
      if (result.ok) {
        commit((c) => afterRestore(c, field, result.version));
        if (field !== 'focal') setTexts((typed) => ({ ...typed, [field]: restore.values[field] ?? '' }));
        setNotice(null);
        setLast((l) => ({ version: field === 'alt' ? (l?.version ?? null) : result.version, undone: true }));
        told();
        // The button goes with its undo: the focus goes to what it put back.
        focus.current?.querySelector<HTMLElement>(field === 'focal' ? `#${ID}-focal` : `#${ID}-${field}`)?.focus();
      } else if (result.code === 'version_conflict') {
        commit(afterConflict);
        setNotice('conflict');
        await reread();
      } else setNotice(result.code === 'auth' ? 'auth' : 'updateError');
    } catch {
      setNotice('updateError');
    } finally {
      setInFlight((n) => n - 1);
    }
  };

  /**
   * „Afturkalla“ beside a field whose last change this panel can still undo, and is not being typed in
   * again; none while any save or undo is in flight, whose version the undo would have to be guarded by.
   */
  const undoButton = (field: DetailField, label: string) =>
    undo && !busy && canUndo(chain, field) && (field === 'focal' || next[field] === saved[field].trim()) ? (
      <button type="button" className="undo-btn" aria-label={`${t.library.undo.undo}: ${label}`} disabled={busy} onClick={() => void undoField(field)} data-testid={`${ID}-undo-${field}`}>
        <Icon name="restore" />
        {t.library.undo.undo}
      </button>
    ) : null;

  const loadPreview = async () => {
    const result = await assetPreviewAction(file.id).catch(() => null);
    if (result?.ok) setUrl(result.url);
    else setNotice(result?.ok === false && result.code === 'auth' ? 'auth' : 'previewError');
  };

  // A file the page found no thumbnail for: the preview action makes one (or signs the original
  // of a file that cannot have one). Once, on the first render.
  useEffect(() => {
    if (initialUrl === null) void loadPreview();
  }, []);

  const previewFailed = async () => {
    if (resigns >= MAX_PREVIEW_RESIGNS) return setNotice('previewError');
    setResigns(resigns + 1);
    await loadPreview();
  };

  const live = usage.some((u) => u.live);
  // Each text is a column with a limit of its own: a paste that does not fit is cut with what was
  // left out shown under the field (WR-03), never silently.
  const pastes = { alt: useLostPaste(MAX_ALT_LENGTH), caption: useLostPaste(MAX_CAPTION_LENGTH, false), credit: useLostPaste(MAX_CREDIT_LENGTH) };
  const namePaste = useLostPaste(MAX_NAME_LENGTH);
  const field = (name: TextField) => ({
    id: `${ID}-${name}`,
    name,
    value: texts[name],
    'aria-describedby': fieldHelpId(`${ID}-${name}`),
    onPaste: pastes[name].taking((next) => setTexts((s) => ({ ...s, [name]: next }))),
    onChange: (e: { target: { value: string } }) => setTexts((s) => ({ ...s, [name]: e.target.value })),
  });
  const lost = (name: TextField) => <LostText text={pastes[name].lost} onDismiss={pastes[name].forget} testId={`${ID}-${name}-lost`} />;

  const facts = (
    <dl className="lib-facts mono">
      <dt>{t.library.col.type}</dt>
      <dd data-testid="asset-type">{kindLabel(file.mime)}</dd>
      {file.pages === null ? null : (
        <>
          <dt>{t.library.col.pages}</dt>
          <dd data-testid="asset-pages">{file.pages}</dd>
        </>
      )}
      {isDocument ? null : (
        <>
          <dt>{t.library.col.dimensions}</dt>
          <dd data-testid="asset-dimensions">{t.asset.dimensions.replace('{width}', String(file.width)).replace('{height}', String(file.height))}</dd>
        </>
      )}
      <dt>{t.library.col.size}</dt>
      <dd data-testid="asset-size">{formatBytes(file.bytes)}</dd>
      <dt>{t.library.col.uploaded}</dt>
      <dd data-testid="asset-uploaded">
        <time dateTime={file.createdAt}>{file.uploaded}</time>
      </dd>
      {name.saved === file.ownName ? null : (
        <>
          <dt>{t.library.detail.ownName}</dt>
          <dd data-testid="asset-own-name">{file.ownName}</dd>
        </>
      )}
    </dl>
  );

  const original = (
    <a href={originalHref} target="_blank" rel="noreferrer" className="btn btn-line btn-sm lib-original" aria-label={isSvg ? t.library.detail.originalSaved : t.library.detail.original}>
      {isSvg ? t.library.detail.saveOriginal : t.library.detail.openOriginal}
      <Icon name="arrowUpRight" />
    </a>
  );

  return (
    <section className={sheet ? 'lib-panel lib-sheet' : 'lib-panel'} aria-labelledby={sheet ? undefined : `${ID}-panel-title`} data-testid="asset-panel">
      {sheet ? null : (
        <div className="lib-panel-h">
          <h2 id={`${ID}-panel-title`} ref={heading} tabIndex={-1} data-testid="asset-filename">
            {name.saved}
          </h2>
          {closeHref ? (
            <Link ref={close} href={closeHref} scroll={false} className="icbtn lib-close" aria-label={t.library.detail.close}>
              <Icon name="close" size={20} />
            </Link>
          ) : null}
        </div>
      )}
      <div ref={focus} className="lib-edit">
        {isDocument ? (
          <div className="thumb lib-doc" data-testid="asset-document">
            <Icon name="file" size={20} />
            <span>{t.library.pdf}</span>
          </div>
        ) : url !== null && isSvg ? (
          // No focal point: an SVG is shown whole, whatever its place.
          <SvgPreview id={ID} url={url} alt={saved.alt ?? ''} onError={() => void previewFailed()} />
        ) : url !== null ? (
          <div className="lib-preview">
            <FocalPointPicker
              id={ID}
              url={url}
              alt={saved.alt}
              focal={focal}
              onSave={(point) => void saveFocal(point)}
              onImageError={() => void previewFailed()}
              aside={undoButton('focal', t.editor.image.focalShort)}
            />
          </div>
        ) : (
          <div className="thumb" />
        )}
        {file.hasText === false ? (
          <NoticeBox tone="info" data-testid="asset-scanned">
            {t.library.scanned}
          </NoticeBox>
        ) : null}
        <form
          className="lib-texts"
          onSubmit={(e) => {
            e.preventDefault();
            void saveForm();
          }}
        >
          <Field
            label={t.library.detail.name}
            htmlFor={`${ID}-name`}
            help={t.library.detail.nameHelp}
            after={<LostText text={namePaste.lost} onDismiss={namePaste.forget} testId={`${ID}-name-lost`} />}
          >
            <input
              type="text"
              id={`${ID}-name`}
              name="name"
              maxLength={MAX_NAME_LENGTH}
              value={name.typed}
              aria-describedby={fieldHelpId(`${ID}-name`)}
              onPaste={namePaste.taking((typed) => setName((n) => ({ ...n, typed })))}
              onChange={(e) => setName((n) => ({ ...n, typed: e.target.value }))}
            />
          </Field>
          {/* A PDF is only linked to (LB-32): alt text, caption and credit are an image's. */}
          {isDocument ? null : (
            <>
            <Field label={t.library.detail.alt} htmlFor={`${ID}-alt`} help={t.library.detail.altHelp} after={lost('alt')} labelAside={undoButton('alt', t.library.detail.alt)}>
              <input type="text" maxLength={MAX_ALT_LENGTH} {...field('alt')} />
            </Field>
            {next.alt === '' ? <AltMissing /> : null}
            <Field label={t.library.detail.caption} htmlFor={`${ID}-caption`} help={t.library.detail.captionHelp} after={lost('caption')} labelAside={undoButton('caption', t.library.detail.caption)}>
              <textarea rows={2} maxLength={MAX_CAPTION_LENGTH} {...field('caption')} />
            </Field>
            <Field label={t.library.detail.credit} htmlFor={`${ID}-credit`} help={t.library.detail.creditHelp} after={lost('credit')} labelAside={undoButton('credit', t.library.detail.credit)}>
              <input type="text" maxLength={MAX_CREDIT_LENGTH} {...field('credit')} />
            </Field>
            </>
          )}
          <Button type="submit" variant="ink" disabled={busy || (changedTexts.length === 0 && !nameChanged)}>
            {t.library.detail.save}
          </Button>
          <SavedLine line={line} undone={last?.undone ?? false} testId={`${ID}-line`} />
        </form>
      </div>
      {live ? <NoticeBox tone="info">{autoReleases ? t.library.detail.liveSoon : t.library.detail.nextPublish}</NoticeBox> : null}
      {notice === 'auth' ? (
        <NoticeBox as="div" tone="error" role="alert" data-testid={`${ID}-notice`}>
          <strong>{t.editor.signedOut}</strong>{' '}
          <a href="/login" target="_blank" rel="noreferrer">
            {t.editor.signIn}
          </a>
        </NoticeBox>
      ) : notice ? (
        <NoticeBox data-testid={`${ID}-notice`} tone="error" role="alert">
          {messages[notice]}
        </NoticeBox>
      ) : null}
      <section className="lib-usage" aria-labelledby={`${ID}-usage-title`} data-testid="asset-usage">
        <h3 id={`${ID}-usage-title`}>
          {t.library.usage.title}
          {usage.length > 0 ? (
            <>
              {' '}
              <span className="tab-n">{usage.length}</span>
            </>
          ) : null}
        </h3>
        {usage.length === 0 ? (
          <p className="help">{t.library.usage.none}</p>
        ) : (
          <ul>
            {usage.map((use) => {
              const pill = pillOf(use);
              return (
                <li key={use.entryId}>
                  <span className="min-w-0">
                    <Link href={use.href} className={use.title ? 't' : 't text-muted'}>
                      {use.title ?? t.entries.untitled}
                    </Link>
                    {use.typeLabel ? <span className="help">{use.typeLabel}</span> : null}
                  </span>
                  <StatusBadge tone={pill.tone}>{pill.label}</StatusBadge>
                </li>
              );
            })}
          </ul>
        )}
        {trash && tenantId !== undefined && usage.some((use) => use.draft) ? (
          <ReplaceButton tenantId={tenantId} tenantSlug={trash.tenantSlug} file={{ id: file.id, filename: name.saved, kind: isDocument ? 'document' : isSvg ? 'svg' : 'image' }} />
        ) : null}
      </section>
      {facts}
      {trash ? (
        <TrashAsset tenantSlug={trash.tenantSlug} assetId={file.id} libraryHref={trash.libraryHref}>
          {original}
        </TrashAsset>
      ) : (
        <div className="lib-foot">{original}</div>
      )}
    </section>
  );
}

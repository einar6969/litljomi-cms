'use client';

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { registerAssetAction, saveAssetDetailsAction, updateAssetAction, type PickerFile } from '@/app/(editor)/t/[tenant]/asset-actions';
import { MAX_ALT_LENGTH, type AssetChange } from '@/editor/media/asset-metadata';
import { announceFocal, Crop, SvgPreview } from '@/editor/media/asset-view';
import { hashOf, identicalFile } from '@/editor/media/identical';
import { FocalPointPicker } from '@/editor/media/FocalPointPicker';
import { SavedLine } from '@/editor/media/SavedLine';
import { useFileLine } from '@/editor/media/use-file-line';
import { LibraryPicker } from '@/editor/media/LibraryPicker';
import { imageValueOf, startingAlt, withAlt, type ImageValue } from '@/editor/media/picker-selection';
import { loadAssetPreview } from '@/editor/media/preview-loader';
import { pasteOf } from '@/editor/paste-files';
import { uploadRefusalOf } from '@/editor/friction';
import { reportUploadRejected } from '@/editor/report-friction';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { acceptFor, isSvgMime, isSvgRefusal, isSvgUrl, prepareUpload, uploadOriginal, type SvgRefusal } from '../../upload';
import type { FieldProps } from '../field-registry';
import { ImageCard } from '../lists/ImageCard';
import { removedLine, useRemoved } from '../undo';
import { RemovedLine } from '../UndoLine';
import { useLocked } from '../locked';
import { useEditorTenant } from '../tenant-context';
import { Button, buttonClasses } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { AltField } from '@/ui/AltField';
import { describedByOf, fieldHelpId, FieldNotices } from '@/ui/Field';
import { tooSmall } from '../guide';
import { InfoTip } from '@/ui/InfoTip';
import { Notice as NoticeBox, type NoticeTone } from '@/ui/Notice';
import { LabelEnd } from '@/ui/LabelEnd';

type Preview = { url: string; defaultAlt: string | null; focalX: number | null; focalY: number | null; width: number | null; height: number | null };

type Notice = 'uploading' | 'type' | 'size' | 'uploadError' | 'previewError' | 'auth' | 'defaultAltSaved' | 'updateError' | 'typeSvg' | SvgRefusal;

const messages: Record<Notice, string> = {
  uploading: t.editor.image.uploading,
  type: t.editor.image.type,
  size: t.editor.image.size,
  uploadError: t.editor.image.uploadError,
  previewError: t.editor.image.previewError,
  auth: t.editor.signedOut,
  defaultAltSaved: t.editor.image.defaultAltSaved,
  updateError: t.editor.image.updateError,
  typeSvg: t.upload.typeSvg,
  ...t.upload.svg,
};

/** Progress and success are announced politely; everything else is a failure, announced as an alert. */
const isLive = (notice: Notice): boolean => notice === 'uploading' || notice.endsWith('Saved');
const toneOf = (notice: Notice): NoticeTone => (notice === 'uploading' ? 'info' : isLive(notice) ? 'success' : 'error');

/**
 * The notice for an action's refusal: the codes this field has its own text for keep it (`auth`
 * is "signed out"), every other code is the given fallback.
 */
const noticeFor = <C extends string>(code: C, fallback: Notice, own: readonly (C & Notice)[] = []): Notice =>
  code === 'auth' || (own as readonly string[]).includes(code) ? (code as C & Notice) : fallback;

/** A preview that fails to load (an expired signed URL) is signed again at most this many times. */
const MAX_PREVIEW_RESIGNS = 3;

const imageOf = (value: unknown): ImageValue | null => {
  if (typeof value !== 'object' || value === null) return null;
  const { _ref, _kind, alt, decorative } = value as Partial<ImageValue>;
  return typeof _ref === 'string' && _kind === 'asset' ? { _ref, _kind, alt: typeof alt === 'string' ? alt : '', ...(decorative === true ? { decorative } : {}) } : null;
};

/**
 * An image field (§5.2, §5.6). A chosen file is checked before upload (`prepareUpload`), uploaded
 * from the browser to `media-private` with the editor's session, then registered by the server,
 * which reads the object back and makes its thumbnail. The preview is the thumbnail, never the
 * original unless the file cannot have one, through a signed URL valid for 600 seconds, asked for
 * together with the form's other images (`loadAssetPreview`: one request to the tenant's previews
 * route, never a server action), and signed again if it fails to load (expired), at most
 * `MAX_PREVIEW_RESIGNS` times, then a notice. The alt text
 * belongs to this use; the asset's own default alt text and focal point are edited here too
 * (`update_asset`), and on the asset's detail page, linked from here.
 *
 * "Velja úr safni" opens the library in pick mode (docs-1.0:docs/plans/media-library.md section 6.3): a
 * chosen file arrives with its default alt text. A file dropped on the empty field's dashed box is
 * uploaded as a chosen one is, and so is a picture pasted while one of the field's own controls has
 * the focus (never its alt text, which takes a paste as text; `paste-files.ts`). The dashed box takes
 * the focus when it is pressed, so a press and a paste fill an empty field. A paste, like a drop, fills
 * an empty field only: it never replaces an image, which a stray ⌘V could otherwise do unasked.
 * Replacing an image, by upload or from the library, keeps the alt text this use already has.
 *
 * A field with the `svg` option (decision 122.7) takes SVGs too; why one was refused is said here, with what to change.
 *
 * An image with a fixed place on the site (`slot`) is a card that opens these controls in a panel.
 *
 * A field that names the smallest picture its place takes (`minWidth`, `minHeight`) says so when the
 * file is smaller (MD-13): a notice under the image, from the size the preview's read brings. It
 * informs and never blocks, and says nothing of a file whose size is not known.
 */
export function ImageField(props: FieldProps) {
  return props.slot ? <ImageCard {...props} slot={props.slot} /> : <ImageControls {...props} />;
}

type ControlsProps = FieldProps & {
  /** In a panel of its own: one column, the label left to the panel's heading, and how the site cuts the image. */
  panel?: boolean;
  /** The editor's word for removing the image, where it has one. */
  removeLabel?: string;
  /** More to do with the image, after the field's own buttons. */
  actions?: ReactNode;
};

export function ImageControls({ id, label, required, help, notices: given = [], value, onChange, frames, minWidth, minHeight, svg = false, panel = false, removeLabel, actions }: ControlsProps) {
  const tenant = useEditorTenant();
  const image = imageOf(value);
  const ref = image?._ref ?? null;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [resigns, setResigns] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  /** A chosen file that is already in the library, until the editor says which to use. */
  const [twin, setTwin] = useState<{ file: File; existing: PickerFile } | null>(null);
  const [picking, setPicking] = useState(false);
  const [over, setOver] = useState(false);
  // This use's alt text as it is now, for an upload that finishes after the editor typed more.
  const alt = useRef(image?.alt ?? '');
  alt.current = image?.alt ?? '';
  const libraryButton = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLFieldSetElement>(null);
  // WR-15: „Fjarlægja“ here can be taken back, until the field next changes. In a panel the removal is
  // its owner's to take back (a gallery's list, a card with a fixed place), since the panel closes.
  const removal = useRemoved(value, onChange);
  // The button that removed, and the one that took it back, go as they are pressed: the focus stays in
  // the field, on the way to the library, which is there with an image and without.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    libraryButton.current?.focus();
  }, [ref]);
  // The focal point belongs to the file: after its save, the line says where the change is (stage 6).
  const fileLine = useFileLine(tenant.id, ref, tenant.autoReleases === true);

  // The picker gives focus back to the button that opened it; when choosing swapped the empty box
  // for the image, that button is a new one, and takes it instead. Only once a picker has closed.
  const pickerClosed = useRef(false);
  useEffect(() => {
    if (picking) {
      pickerClosed.current = true;
      return;
    }
    if (!pickerClosed.current) return;
    pickerClosed.current = false;
    if (document.activeElement === null || document.activeElement === document.body) libraryButton.current?.focus();
  }, [picking]);

  useEffect(() => {
    setPreview(null);
    if (ref === null) return;
    let live = true;
    loadAssetPreview(tenant.slug, ref)
      .then((result) => {
        if (!live) return;
        if (result.ok) {
          setPreview({ url: result.url, defaultAlt: result.defaultAlt, focalX: result.focalX, focalY: result.focalY, width: result.width ?? null, height: result.height ?? null });
          setNotice((n) => (n === 'previewError' ? null : n));
        } else setNotice(noticeFor(result.code, 'previewError'));
      })
      .catch(() => live && setNotice('previewError'));
    return () => {
      live = false;
    };
  }, [tenant.slug, ref, resigns]);

  const previewFailed = () => {
    if (resigns < MAX_PREVIEW_RESIGNS) setResigns(resigns + 1);
    else setNotice('previewError');
  };

  const typeNotice: Notice = svg ? 'typeSvg' : 'type';

  /** Uploads the file, unless the library has the same one: then the field asks first (SI-09), and `anyway` is the answer. */
  const upload = async (file: File, anyway = false) => {
    setTwin(null);
    const prepared = prepareUpload(file, tenant.id, false, svg);
    if (!prepared.ok) {
      reportUploadRejected(uploadRefusalOf(file, prepared.reason));
      setNotice(prepared.reason === 'type' ? typeNotice : isSvgMime(file.type) ? 'svg-size' : 'size');
      return;
    }
    setBusy(true);
    setNotice('uploading');
    try {
      const hash = anyway ? null : await hashOf(file);
      const existing = hash === null ? null : await identicalFile(createBrowserEditorClient(), tenant.id, hash, 'image');
      if (existing) {
        setNotice(null);
        setTwin({ file, existing });
        return;
      }
      if (!(await uploadOriginal(createBrowserEditorClient(), prepared.path, file))) {
        setNotice('uploadError');
        return;
      }
      const result = await registerAssetAction(tenant.slug, prepared.assetId, prepared.path, prepared.filename, prepared.name);
      if (!result.ok) {
        setNotice(isSvgRefusal(result.code) ? result.code : result.code === 'type' ? typeNotice : noticeFor(result.code, 'uploadError', ['size']));
        return;
      }
      setNotice(null);
      onChange({ _ref: result.assetId, _kind: 'asset', alt: startingAlt(result, alt.current) } satisfies ImageValue);
    } catch {
      setNotice('uploadError');
    } finally {
      setBusy(false);
    }
  };

  /**
   * Saves the file's focal point alone through `save_asset_detail_fields` (the rest as the row holds it), which returns
   * the version the save produced: the line under the image then says where the change is (stage 6).
   */
  const saveFocal = async (point: { x: number; y: number } | null) => {
    if (!image || !preview) return;
    const assetId = image._ref;
    try {
      const result = await saveAssetDetailsAction(assetId, { focal: point });
      if (result.ok) {
        announceFocal(assetId, point);
        setPreview((p) => (p === null ? p : { ...p, focalX: point?.x ?? null, focalY: point?.y ?? null }));
        setNotice(null);
        fileLine.saved(result.version);
      } else {
        setNotice(noticeFor(result.code, 'updateError'));
      }
    } catch {
      setNotice('updateError');
    }
  };

  /** Saves a change to the asset's default alt text (`update_asset`); the rest is kept as stored. */
  const updateAsset = async (change: AssetChange, saved: Notice) => {
    if (!image || !preview) return;
    try {
      const result = await updateAssetAction(image._ref, change);
      if (result.ok) {
        if (change.focal !== undefined) announceFocal(image._ref, change.focal);
        setPreview((p) =>
          p === null
            ? p
            : {
                ...p,
                ...(change.focal !== undefined ? { focalX: change.focal?.x ?? null, focalY: change.focal?.y ?? null } : {}),
                ...(change.defaultAlt !== undefined ? { defaultAlt: change.defaultAlt } : {}),
              },
        );
        setNotice(saved);
      } else {
        setNotice(noticeFor(result.code, 'updateError'));
      }
    } catch {
      setNotice('updateError');
    }
  };

  // A picture pasted while the focus is in this field (MD-08): the first file, as a drop takes it,
  // none while an upload is on its way, and only into an empty field. Heard on the window, where the
  // browser sends a paste made outside text; a paste elsewhere on the page, or into this field's alt
  // text, is not this field's.
  const locked = useLocked();
  const pasted = useRef((_file: File) => {});
  pasted.current = (file) => {
    if (!busy && !locked) void upload(file);
  };
  const empty = useRef(ref === null);
  empty.current = ref === null;
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const found = pasteOf(event);
      if (found === null || found.focus === null || !root.current?.contains(found.focus) || !empty.current) return;
      event.preventDefault();
      pasted.current(found.files[0]!);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, []);

  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
  const drop = {
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = busy || locked ? 'none' : 'copy';
      setOver(!locked);
    },
    onDragLeave: (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false);
    },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setOver(false);
      const file = event.dataTransfer.files[0];
      if (file && !busy && !locked) void upload(file);
    },
  };

  // A plain button, for the ref that focus comes back to.
  const fromLibrary = (
    <button ref={libraryButton} type="button" className={buttonClasses('secondary', 'sm')} disabled={busy} onClick={() => setPicking(true)}>
      {t.editor.image.fromLibrary}
    </button>
  );

  // The picker is a <label>, which has no disabled state: while busy or locked it says so with aria-disabled.
  // The native input is visually hidden but still the label's control: focusable, named, and what a
  // test or a screen reader reaches.
  const picker = (
    <label
      htmlFor={id}
      aria-disabled={busy || locked || undefined}
      className={`${buttonClasses('secondary', 'sm')} relative has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-text`}
    >
      {image ? t.editor.image.replace : t.editor.image.choose}
      <input
        id={id}
        name={id}
        type="file"
        accept={acceptFor(false, svg)}
        required={required && !image}
        disabled={busy}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />
    </label>
  );
  // The picture against its place (MD-13), once its size is known; with what the form itself found.
  const small = image && preview && preview.width !== null && preview.height !== null ? tooSmall({ minWidth, minHeight }, { width: preview.width, height: preview.height }) : null;
  const notices = small ? [...given, small] : given;
  const guide = <FieldNotices id={id} notices={notices} />;
  const detailsHref = (of: ImageValue) => `/t/${encodeURIComponent(tenant.slug)}/assets/${of._ref}`;
  // An SVG (decision 122.7) is shown whole wherever it stands: no focal point, and no crops to show.
  const drawing = preview !== null && isSvgUrl(preview.url);
  const focal = (of: ImageValue) =>
    preview && drawing ? (
      <SvgPreview id={id} url={preview.url} alt={of.alt} onError={previewFailed} />
    ) : preview ? (
      <FocalPointPicker
        id={id}
        url={preview.url}
        alt={of.alt}
        focal={preview.focalX !== null && preview.focalY !== null ? { x: preview.focalX, y: preview.focalY } : null}
        onSave={(point) => void saveFocal(point)}
        onImageError={previewFailed}
        panel={panel}
        autoReleases={tenant.autoReleases === true}
      />
    ) : (
      <div className="thumb" />
    );
  const altField = (of: ImageValue) => (
    <div className="fld">
      <AltField
        id={`${id}-alt`}
        name={`${id}-alt`}
        about={`${id}:${of._ref}`}
        value={of.alt}
        decorative={of.decorative}
        fromLibrary={preview !== null && of.alt === (preview.defaultAlt ?? '')}
        maxLength={MAX_ALT_LENGTH}
        onChange={(next) => onChange(withAlt(of, next))}
      />
      <div className="acts">
        <Button
          variant="quiet"
          size="sm"
          className="alt-keep"
          disabled={!preview || of.alt === (preview.defaultAlt ?? '')}
          onClick={() => void updateAsset({ defaultAlt: of.alt === '' ? null : of.alt }, 'defaultAltSaved')}
        >
          {t.editor.image.saveDefaultAlt}
        </Button>
      </div>
    </div>
  );
  const crops =
    frames && preview && !drawing ? (
      <figure className="crops">
        <figcaption className="lab">
          {t.editor.gallery.crops}
          {frames.length > 1 ? <InfoTip label={t.editor.gallery.cropsAbout}>{t.editor.gallery.cropsVary}</InfoTip> : null}
        </figcaption>
        {/* As wide as makes the frames 132 px high together, where the panel has that room. */}
        <div className="crops-row" style={{ maxWidth: frames.reduce((sum, frame) => sum + (frame.width / frame.height) * 132 + 10, -10) }}>
          {frames.map((frame) => (
            <span key={frame.label} style={{ flexGrow: frame.width / frame.height }}>
              <Crop ratio={frame.width / frame.height} view={{ url: preview.url, focal: preview.focalX !== null && preview.focalY !== null ? { x: preview.focalX, y: preview.focalY } : null }} />
              <span className="help">{frame.label}</span>
            </span>
          ))}
        </div>
      </figure>
    ) : null;
  const said = twin ? (
    <NoticeBox as="div" tone="info" role="status" data-testid={`${id}-identical`}>
      {t.upload.identical.replace('{name}', twin.existing.filename)}
      <div className="note-acts">
        <Button
          size="sm"
          onClick={() => {
            refocus.current = true;
            setTwin(null);
            onChange(imageValueOf(twin.existing, alt.current));
          }}
        >
          {t.upload.use}
        </Button>
        <Button size="sm" onClick={() => void upload(twin.file, true)}>
          {t.upload.anyway}
        </Button>
      </div>
    </NoticeBox>
  ) : notice ? (
    // Progress and success are announced politely, failures as alerts. Not role="status": the
    // form's save status is the page's one status element.
    <NoticeBox
      data-testid={`${id}-notice`}
      tone={toneOf(notice)}
      {...(isLive(notice) ? { 'aria-live': 'polite' as const } : { role: 'alert' })}
    >
      {messages[notice]}
    </NoticeBox>
  ) : null;
  return (
    <fieldset ref={root} className={panel ? 'fld imgp-set' : 'fld'} aria-describedby={describedByOf(id, { help, notices })}>
      <legend className={panel ? 'sr-only' : 'lab mb-1.5'}>{label}</legend>
      <LabelEnd id={id} />
      {/* The module's help text (FieldKind.help), in Field's help slot and style, under the label. */}
      {help ? (
        <span id={fieldHelpId(id)} className="help mb-1.5">
          {help}
        </span>
      ) : null}
      {image && panel ? (
        // In its panel: the image, what it is called by, how the site cuts it, then what can be done with it.
        <div className="imgp">
          {focal(image)}
          {altField(image)}
          {crops}
          {guide}
          <div className="imgp-more">
            {actions}
            <a href={detailsHref(image)} target="_blank" rel="noopener" aria-label={t.editor.image.details}>
              {t.editor.image.detailsShort}
              <Icon name="arrowUpRight" />
            </a>
          </div>
          {said}
          <SavedLine line={fileLine.line} testId={`${id}-line`} inForm />
          <div className="imgp-foot">
            {picker}
            {fromLibrary}
            <Button variant="quiet" size="sm" className="imgp-remove" onClick={() => onChange(undefined)}>
              {removeLabel ?? t.editor.image.remove}
            </Button>
          </div>
        </div>
      ) : image ? (
        <div className="imgf">
          {focal(image)}
          <div className="fld gap-2.5">
            {altField(image)}
            <div className="acts">
              {picker}
              {fromLibrary}
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  refocus.current = true;
                  removal.remove(removedLine(label));
                }}
              >
                {removeLabel ?? t.editor.image.remove}
              </Button>
              {actions}
            </div>
            {/* A new tab (a plain link, no client navigation), so the form and anything not yet autosaved stay where they are. */}
            <a href={detailsHref(image)} target="_blank" rel="noopener" className="text-sm">
              {t.editor.image.details}
            </a>
          </div>
        </div>
      ) : (
        // Pressed, the box holds the focus (no stop of its own in the tab order), so a paste finds the field.
        <div className="drop" tabIndex={-1} data-over={over || undefined} {...drop}>
          <Icon name="images" size={20} />
          <div className="acts justify-center">
            {picker}
            {fromLibrary}
          </div>
        </div>
      )}
      {image && panel ? null : guide}
      {image && panel ? null : said}
      {/* Always in the page, empty until a save, so that its first words are announced. */}
      {image && !panel ? <SavedLine line={fileLine.line} testId={`${id}-line`} inForm /> : null}
      {panel ? null : <RemovedLine removed={removal.removed} announcement={removal.announcement} onUndone={() => (refocus.current = true)} />}
      {picking ? (
        <LibraryPicker
          mode="one"
          kind={svg ? 'image-svg' : 'image'}
          fieldLabel={label}
          currentAlt={alt.current}
          returnFocus={libraryButton}
          onPick={([file]) => {
            if (!file) return;
            setNotice(null);
            setTwin(null);
            onChange(imageValueOf(file, alt.current));
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </fieldset>
  );
}

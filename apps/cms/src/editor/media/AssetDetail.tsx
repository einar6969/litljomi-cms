'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { assetPreviewAction, updateAssetAction, updateAssetTextAction } from '@/app/(editor)/t/[tenant]/asset-actions';
import { t } from '@/i18n/is';
import { AltMissing } from '@/ui/AltMissing';
import { Button } from '@/ui/Button';
import { Field, fieldHelpId } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Notice as NoticeBox } from '@/ui/Notice';
import { StatusBadge, type BadgeTone } from '@/ui/StatusBadge';
import { MAX_ALT_LENGTH, MAX_CAPTION_LENGTH, MAX_CREDIT_LENGTH, type AssetChange } from './asset-metadata';
import type { FocalPoint } from './focal-point';
import { FocalPointPicker } from './FocalPointPicker';
import { TrashAsset } from './TrashAsset';
import { formatBytes, kindLabel } from './library-format';

/** The file as the panel shows it, read from `api.asset_list` under the editor's session. */
export type AssetFile = {
  id: string;
  filename: string;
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
 * publish note), `state` the pill, which says "Á vefnum" only for a publish proven live (§7.4).
 */
export type AssetUse = { entryId: string; href: string; title: string | null; typeLabel: string; live: boolean; state: { label: string; tone: BadgeTone } };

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
};

type Notice = 'focalSaved' | 'saved' | 'updateError' | 'previewError' | 'auth';

const messages: Record<Exclude<Notice, 'auth'>, string> = {
  focalSaved: t.editor.image.focalSaved,
  saved: t.library.detail.saved,
  updateError: t.editor.image.updateError,
  previewError: t.editor.image.previewError,
};

/** A preview that fails to load (an expired signed URL) is signed again at most this many times. */
const MAX_PREVIEW_RESIGNS = 3;

const ID = 'asset';

type Texts = { alt: string; caption: string; credit: string };
const textsOf = (file: AssetFile): Texts => ({ alt: file.defaultAlt ?? '', caption: file.caption ?? '', credit: file.credit ?? '' });
const trimmed = (texts: Texts): Texts => ({ alt: texts.alt.trim(), caption: texts.caption.trim(), credit: texts.credit.trim() });
const same = (a: Texts, b: Texts) => a.alt === b.alt && a.caption === b.caption && a.credit === b.credit;
const orNull = (s: string) => (s === '' ? null : s);

/** Whether a key press belongs to a text the editor is typing in, where Escape must not close the panel. */
const inTextField = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * One file's details (docs-1.0:docs/plans/media-library.md section 6.1; spec §5.6): its thumbnail with the
 * focal point picker, its type, size, dimensions and upload date, a link to its original, its
 * default alt text, caption and credit saved together with one button (`updateAssetTextAction`),
 * and the entries that use it, and „Eyða" (H2: into the trash, refused while the file is in use).
 * The focal point is saved on its own (`updateAssetAction`). Alt text per use is edited in each
 * entry's image field and is what the site receives. A file the site shows says that a changed
 * caption, credit or focal point reaches the site at the next publish, or within minutes when the
 * tenant's automatic releases are on (`autoReleases`).
 *
 * In the library (`closeHref`) it is the panel beside the files: it takes focus on its heading when
 * it opens, and its close link, or Escape outside a text field, goes back to the files. On the
 * file's own page it is the page's content.
 */
export function AssetDetail({ file, url: initialUrl, usage, originalHref, closeHref, trash, sheet = false, autoReleases }: Props) {
  const [url, setUrl] = useState(initialUrl);
  const isDocument = file.mime === 'application/pdf';
  const [resigns, setResigns] = useState(0);
  const [focal, setFocal] = useState(file.focal);
  const [saved, setSaved] = useState(() => textsOf(file));
  const [texts, setTexts] = useState(() => textsOf(file));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const close = useRef<HTMLAnchorElement>(null);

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

  const saveFocal = async (next: FocalPoint | null) => {
    try {
      const result = await updateAssetAction(file.id, { focal: next } satisfies AssetChange);
      if (result.ok) {
        setFocal(next);
        setNotice('focalSaved');
      } else setNotice(result.code === 'auth' ? 'auth' : 'updateError');
    } catch {
      setNotice('updateError');
    }
  };

  const next = trimmed(texts);
  const saveTexts = async () => {
    setSaving(true);
    try {
      const result = await updateAssetTextAction(file.id, { defaultAlt: orNull(next.alt), caption: orNull(next.caption), credit: orNull(next.credit) });
      if (result.ok) {
        setSaved(next);
        setTexts(next);
        setNotice('saved');
      } else setNotice(result.code === 'auth' ? 'auth' : 'updateError');
    } catch {
      setNotice('updateError');
    } finally {
      setSaving(false);
    }
  };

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
  const field = (name: keyof Texts) => ({
    id: `${ID}-${name}`,
    name,
    value: texts[name],
    'aria-describedby': fieldHelpId(`${ID}-${name}`),
    onChange: (e: { target: { value: string } }) => setTexts((s) => ({ ...s, [name]: e.target.value })),
  });

  const facts = (
    <dl className="lib-facts mono">
      <dt>{t.library.col.type}</dt>
      <dd data-testid="asset-type">{kindLabel(file.mime)}</dd>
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
    </dl>
  );

  const original = (
    <a href={originalHref} target="_blank" rel="noreferrer" className="btn btn-line btn-sm lib-original" aria-label={t.library.detail.original}>
      {t.library.detail.openOriginal}
      <Icon name="arrowUpRight" />
    </a>
  );

  return (
    <section className={sheet ? 'lib-panel lib-sheet' : 'lib-panel'} aria-labelledby={sheet ? undefined : `${ID}-panel-title`} data-testid="asset-panel">
      {sheet ? null : (
        <div className="lib-panel-h">
          <h2 id={`${ID}-panel-title`} ref={heading} tabIndex={-1} data-testid="asset-filename">
            {file.filename}
          </h2>
          {closeHref ? (
            <Link ref={close} href={closeHref} scroll={false} className="icbtn lib-close" aria-label={t.library.detail.close}>
              <Icon name="close" size={20} />
            </Link>
          ) : null}
        </div>
      )}
      {isDocument ? (
        <div className="thumb lib-doc" data-testid="asset-document">
          <Icon name="file" size={20} />
          <span>{t.library.pdf}</span>
        </div>
      ) : url !== null ? (
        <div className="lib-preview">
          <FocalPointPicker id={ID} url={url} alt={saved.alt} focal={focal} onSave={(point) => void saveFocal(point)} onImageError={() => void previewFailed()} />
        </div>
      ) : (
        <div className="thumb" />
      )}
      {/* A PDF is only linked to (LB-32): alt text, caption and credit are an image's. */}
      {isDocument ? null : (
        <form
          className="lib-texts"
          onSubmit={(e) => {
            e.preventDefault();
            void saveTexts();
          }}
        >
          <Field label={t.library.detail.alt} htmlFor={`${ID}-alt`} help={t.library.detail.altHelp}>
            <input type="text" maxLength={MAX_ALT_LENGTH} {...field('alt')} />
          </Field>
          {next.alt === '' ? <AltMissing /> : null}
          <Field label={t.library.detail.caption} htmlFor={`${ID}-caption`} help={t.library.detail.captionHelp}>
            <textarea rows={2} maxLength={MAX_CAPTION_LENGTH} {...field('caption')} />
          </Field>
          <Field label={t.library.detail.credit} htmlFor={`${ID}-credit`} help={t.library.detail.creditHelp}>
            <input type="text" maxLength={MAX_CREDIT_LENGTH} {...field('credit')} />
          </Field>
          <Button type="submit" variant="ink" disabled={saving || same(next, saved)}>
            {t.library.detail.save}
          </Button>
        </form>
      )}
      {live ? <NoticeBox tone="info">{autoReleases ? t.library.detail.liveSoon : t.library.detail.nextPublish}</NoticeBox> : null}
      {notice === 'auth' ? (
        <NoticeBox as="div" tone="error" role="alert" data-testid={`${ID}-notice`}>
          <strong>{t.editor.signedOut}</strong>{' '}
          <a href="/login" target="_blank" rel="noreferrer">
            {t.editor.signIn}
          </a>
        </NoticeBox>
      ) : notice ? (
        <NoticeBox
          data-testid={`${ID}-notice`}
          tone={notice === 'saved' || notice === 'focalSaved' ? 'success' : 'error'}
          {...(notice === 'saved' || notice === 'focalSaved' ? { 'aria-live': 'polite' as const } : { role: 'alert' })}
        >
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
              const pill = use.state;
              return (
                <li key={use.entryId}>
                  <span className="min-w-0">
                    <Link href={use.href} className={use.title ? 't' : 't text-muted'}>
                      {use.title ?? t.entries.untitled}
                    </Link>
                    <span className="help">{use.typeLabel}</span>
                  </span>
                  <StatusBadge tone={pill.tone}>{pill.label}</StatusBadge>
                </li>
              );
            })}
          </ul>
        )}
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

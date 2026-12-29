'use client';

import { NodeViewWrapper, ReactNodeViewRenderer, type Extensions, type Node, type ReactNodeViewProps } from '@tiptap/react';
import { useEffect, useState } from 'react';
import type { PreviewResult } from '@/editor/media/preview-loader';
import { t } from '@/i18n/is';

/** A file's preview in the text: its thumbnail's signed URL, its default alt text, and its own caption where the read gave it. */
export type ImagePreview = { url: string; defaultAlt: string | null; caption?: string | null };

/** The previews of one field's images, asked for once per file and shared by the text and its toolbar. */
export type ImagePreviews = {
  get(ref: string): Promise<ImagePreview | null>;
  /** Signs the file's preview again (an expired URL). */
  refresh(ref: string): Promise<ImagePreview | null>;
};

/**
 * The previews of the images in one field, read by `load`: in a form, the tenant's previews route
 * with the form's other images (`loadAssetPreview`), never a server action.
 */
export function imagePreviews(load: (ref: string) => Promise<PreviewResult>): ImagePreviews {
  const cache = new Map<string, Promise<ImagePreview | null>>();
  const fetchOne = (ref: string): Promise<ImagePreview | null> => {
    const pending = load(ref)
      .then((result) => (result.ok ? { url: result.url, defaultAlt: result.defaultAlt, ...(result.caption === undefined ? {} : { caption: result.caption }) } : null))
      .catch(() => null)
      .then((preview) => {
        // A failure is not kept, so the next ask tries again.
        if (preview === null) cache.delete(ref);
        return preview;
      });
    cache.set(ref, pending);
    return pending;
  };
  return {
    get: (ref) => cache.get(ref) ?? fetchOne(ref),
    refresh: (ref) => fetchOne(ref),
  };
}

/** A preview that fails to load (an expired signed URL) is signed again at most this many times, as in an image field. */
const MAX_PREVIEW_RESIGNS = 3;

type ViewOptions = { previews: ImagePreviews };

/**
 * An image in the text of a field whose `images` option is on: the file's thumbnail through a signed
 * URL (`imagePreviews`), with this use's alt text, and its caption under it when it has one (MD-06),
 * as a site shows it. Clicking it, or reaching it with the arrow keys, selects it; the toolbar then
 * shows its alt text, its caption, replace and remove (RichTextField), where the caption is written.
 */
function RichTextImageView({ node, selected, extension }: ReactNodeViewProps) {
  const { previews } = extension.options as ViewOptions;
  const ref = (node.attrs.asset as { _ref?: unknown } | undefined)?._ref;
  const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : '';
  const caption = typeof node.attrs.caption === 'string' ? node.attrs.caption.trim() : '';
  const [preview, setPreview] = useState<ImagePreview | null | undefined>(undefined);
  const [resigns, setResigns] = useState(0);
  useEffect(() => {
    if (typeof ref !== 'string') {
      setPreview(null);
      return;
    }
    let live = true;
    (resigns === 0 ? previews.get(ref) : previews.refresh(ref)).then((p) => live && setPreview(p));
    return () => {
      live = false;
    };
  }, [previews, ref, resigns]);

  return (
    <NodeViewWrapper className="rt-img" data-asset={typeof ref === 'string' ? ref : ''} data-selected={selected || undefined}>
      {preview ? (
        <img src={preview.url} alt={alt} draggable={false} onError={() => (resigns < MAX_PREVIEW_RESIGNS ? setResigns(resigns + 1) : setPreview(null))} />
      ) : (
        <div className="thumb">{preview === null ? <span className="help">{t.editor.image.previewError}</span> : null}</div>
      )}
      {caption === '' ? null : <div className="rt-cap">{caption}</div>}
    </NodeViewWrapper>
  );
}

/**
 * The v1 extensions with the image node shown as `RichTextImageView`. Only a field whose `images`
 * option is on uses them; every other field keeps the v1 extensions exactly. The node's schema,
 * attributes and parsing are the v1 node's: a pasted `<img>` still never becomes a node.
 */
export function withImageView(extensions: Extensions, previews: ImagePreviews): Extensions {
  return extensions.map((extension) =>
    extension.name === 'image'
      ? (extension as Node).extend<ViewOptions>({
          addOptions() {
            return { ...this.parent?.(), previews };
          },
          addNodeView() {
            return ReactNodeViewRenderer(RichTextImageView);
          },
        })
      : extension,
  );
}

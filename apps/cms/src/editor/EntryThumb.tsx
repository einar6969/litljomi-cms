'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadAssetPreview } from './media/preview-loader';
import { isSvgUrl } from './upload';

/** An entry's picture: its signed thumbnail and where the focal point puts it. */
export type Picture = { url: string; position: string };

export type Pictures = {
  /** The file's picture; null while it is on its way, and for a file that has none. */
  of: (assetId: string | null | undefined) => Picture | null;
  /** The picture did not load: its address, good for ten minutes, may have expired. */
  failed: (assetId: string) => void;
};

/** A picture that fails this soon after it was asked for has not expired: there is nothing to ask again. */
const FRESH_MS = 30_000;

/**
 * The pictures of the entries shown, by file id: asked for through the previews route in batches
 * (preview-loader.ts), so the page itself waits for none of them, and held here, so that another view
 * of the same entries asks for nothing. Only thumbnails, and an SVG, which has none and is small: any other
 * file without one has no picture here, never its full-size original.
 */
export function useEntryPictures(tenantSlug: string, assetIds: readonly (string | null | undefined)[]): Pictures {
  const [pictures, setPictures] = useState<ReadonlyMap<string, Picture | null>>(() => new Map());
  const asked = useRef(new Map<string, number>());
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const ask = useCallback(
    (id: string) => {
      asked.current.set(id, Date.now());
      void loadAssetPreview(tenantSlug, id).then((result) => {
        if (!live.current) return;
        const picture = result.ok && (result.thumbnail || isSvgUrl(result.url)) ? { url: result.url, position: `${(result.focalX ?? 0.5) * 100}% ${(result.focalY ?? 0.5) * 100}%` } : null;
        setPictures((was) => new Map(was).set(id, picture));
      });
    },
    [tenantSlug],
  );
  const wanted = assetIds.filter((id) => typeof id === 'string').join();
  useEffect(() => {
    for (const id of wanted === '' ? [] : wanted.split(',')) if (!asked.current.has(id)) ask(id);
  }, [wanted, ask]);
  return useMemo(
    () => ({
      of: (id) => (id ? (pictures.get(id) ?? null) : null),
      failed: (id) => {
        if (Date.now() - (asked.current.get(id) ?? 0) < FRESH_MS) setPictures((was) => new Map(was).set(id, null));
        else ask(id);
      },
    }),
    [pictures, ask],
  );
}

/**
 * The picture in its box, which keeps its size whether a picture comes or not, so nothing moves.
 * `children` stand in the box while there is none. Decorative: the title beside it names the entry.
 * A picture shown `whole` is not cut, so its focal point has nothing to say.
 */
export function EntryPicture({ pictures, assetId, className = 'row-thumb', whole = false, children }: { pictures: Pictures; assetId: string | null; className?: string; whole?: boolean; children?: ReactNode }) {
  const picture = pictures.of(assetId);
  return (
    <span className={className} aria-hidden="true">
      {picture ? <img src={picture.url} alt="" loading="lazy" decoding="async" draggable={false} style={whole ? undefined : { objectPosition: picture.position }} onError={() => pictures.failed(assetId!)} /> : children}
    </span>
  );
}

/** One entry's picture where it stands by itself: the start page, the search. */
export function EntryThumb({ tenantSlug, assetId }: { tenantSlug: string; assetId: string | null }) {
  const pictures = useEntryPictures(tenantSlug, [assetId]);
  return <EntryPicture pictures={pictures} assetId={assetId} />;
}

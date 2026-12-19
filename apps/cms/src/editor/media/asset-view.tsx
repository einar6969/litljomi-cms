'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Icon } from '@/ui/Icon';
import { loadAssetPreview } from './preview-loader';

/** What a picture in the form needs of its file. */
export type AssetView = { url: string; focal: { x: number; y: number } | null };

/** A file's focal point changed on this page: every picture of it follows, wherever it is shown. */
const listeners = new Set<(id: string, focal: AssetView['focal']) => void>();
export const announceFocal = (id: string, focal: AssetView['focal']): void => listeners.forEach((listener) => listener(id, focal));

/** A preview that fails to load (its signed address has expired) is signed again at most this often. */
const MAX_RESIGNS = 3;

/**
 * A file's thumbnail and focal point, asked for together with the page's other pictures
 * (`loadAssetPreview`), and signed again when the address has expired. Null while it loads, and when
 * there is none: the frame around it keeps its size either way.
 */
export function useAssetView(tenantSlug: string, id: string | null): { view: AssetView | null; failed: () => void } {
  const [view, setView] = useState<AssetView | null>(null);
  // Counted per file, so that another file starts anew without a second read of it.
  const [signed, setSigned] = useState<{ id: string | null; again: number }>({ id, again: 0 });
  const resigns = signed.id === id ? signed.again : 0;
  useEffect(() => {
    if (id === null) {
      setView(null);
      return;
    }
    let live = true;
    void loadAssetPreview(tenantSlug, id).then((result) => {
      if (!live) return;
      setView(result.ok ? { url: result.url, focal: result.focalX !== null && result.focalY !== null ? { x: result.focalX, y: result.focalY } : null } : null);
    });
    const follow = (changed: string, focal: AssetView['focal']) => {
      if (changed === id) setView((was) => (was ? { ...was, focal } : was));
    };
    listeners.add(follow);
    return () => {
      live = false;
      listeners.delete(follow);
      setView(null);
    };
  }, [tenantSlug, id, resigns]);
  const failed = useCallback(() => setSigned((was) => ({ id, again: Math.min((was.id === id ? was.again : 0) + 1, MAX_RESIGNS) })), [id]);
  return { view, failed };
}

/**
 * The CSS `object-position` the sites use for a focal point (the SDK's `focalPosition`): the same
 * percentages whatever the frame's shape, and the centre without one.
 */
export const cropPosition = (focal: AssetView['focal']): string => (focal === null ? '50% 50%' : `${percent(focal.x)} ${percent(focal.y)}`);
// Rounded to 0.1 %, as the SDK rounds it.
const percent = (n: number) => `${Math.round(n * 1000) / 10}%`;

type CropProps = {
  view: AssetView | null;
  onError?: () => void;
  /** The frame's shape, width over height. */
  ratio: number;
  /** Shown in the frame while there is no picture. */
  empty?: 'images' | 'play';
  children?: ReactNode;
};

/**
 * A picture cut to a frame as a site cuts it: filled, around its focal point, never stretched.
 * Decorative: the control it is part of says what it shows.
 */
export function Crop({ view, onError, ratio, empty = 'images', children }: CropProps) {
  return (
    <span className="crop" data-drag-picture="" data-empty={view ? undefined : ''} style={{ aspectRatio: String(ratio) }}>
      {view ? <img src={view.url} alt="" draggable={false} decoding="async" style={{ objectPosition: cropPosition(view.focal) }} onError={onError} /> : <Icon name={empty} size={20} />}
      {children}
    </span>
  );
}

/** `Crop` of a file by its id. `centred`: cut around its middle, where what shows it knows no focal point. */
export function AssetCrop({ tenantSlug, id, centred = false, ...props }: Omit<CropProps, 'view' | 'onError'> & { tenantSlug: string; id: string | null; centred?: boolean }) {
  const { view, failed } = useAssetView(tenantSlug, id);
  return <Crop {...props} view={view && centred ? { ...view, focal: null } : view} onError={failed} />;
}

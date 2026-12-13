'use client';

import { useEffect, useState } from 'react';
import { loadAssetPreview } from './media/preview-loader';

/**
 * A list row's picture (the type's `preview.media`): the file's signed thumbnail, asked for through
 * the previews route in one batch with the other rows' (preview-loader.ts), so the page itself
 * waits for none of them. The box keeps its size whether a picture comes or not, so nothing moves.
 * Decorative: the title beside it names the entry.
 */
export function EntryThumb({ tenantSlug, assetId }: { tenantSlug: string; assetId: string | null }) {
  const [src, setSrc] = useState<{ url: string; position: string } | null>(null);
  useEffect(() => {
    setSrc(null);
    if (!assetId) return;
    let live = true;
    void loadAssetPreview(tenantSlug, assetId).then((result) => {
      if (live && result.ok) setSrc({ url: result.url, position: `${(result.focalX ?? 0.5) * 100}% ${(result.focalY ?? 0.5) * 100}%` });
    });
    return () => {
      live = false;
    };
  }, [tenantSlug, assetId]);
  return (
    <span className="row-thumb" aria-hidden="true">
      {src ? <img src={src.url} alt="" loading="lazy" decoding="async" style={{ objectPosition: src.position }} /> : null}
    </span>
  );
}

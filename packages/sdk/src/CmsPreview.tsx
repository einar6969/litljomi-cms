'use client';

import { Suspense, lazy, useEffect, useState } from 'react';
import type { BundlePreview } from './bundle.ts';
import { PREVIEW_ENDED_PATH, previewIsOpen } from './preview-cookie.ts';

// Its own file, loaded only by a page that shows a preview: a visitor's page never fetches it.
const PreviewOverlay = lazy(() => import('./PreviewOverlay.tsx'));

/**
 * For a site's root layout, last in `<body>` (0.5.0): `<CmsPreview preview={(await cms().getBundle()).preview} />`.
 *
 * In a preview it shows the bar that says so and leads from a text to its field in the CMS. On the
 * published site it renders nothing. There it only looks whether this browser has a preview open: then the
 * page stands in the preview's place, because a deploy of the site has ended Next.js's draft mode, and the
 * browser goes to the page that says the preview has ended. The server reads no cookie for it, so pages
 * stay static.
 */
export function CmsPreview({ preview }: { preview: BundlePreview | null | undefined }) {
  const shown = Boolean(preview);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (!shown && previewIsOpen(document.cookie)) window.location.replace(PREVIEW_ENDED_PATH);
    // A page the browser had kept, from before a preview was opened or from before it was left.
    const kept = (event: PageTransitionEvent) => {
      if (event.persisted && previewIsOpen(document.cookie) !== shown) window.location.reload();
    };
    window.addEventListener('pageshow', kept);
    return () => window.removeEventListener('pageshow', kept);
  }, [shown]);

  if (!preview || !mounted) return null;
  return (
    <Suspense fallback={null}>
      <PreviewOverlay preview={preview} />
    </Suspense>
  );
}

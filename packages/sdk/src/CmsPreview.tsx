'use client';

import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import type { BundlePreview } from './bundle.ts';
import { PREVIEW_ENDED_PATH } from './preview-cookie.ts';
import { forgetPreview, holdToPreview, isPreviewOpen, type WayOut } from './preview-tab.ts';

// Its own file, loaded only by a page that shows a preview: a visitor's page never fetches it.
const PreviewOverlay = lazy(() => import('./PreviewOverlay.tsx'));

/** The bar is beside the page and never takes it down: a file that didn't load, or an old browser, and there is no bar. */
class WithoutTheBar extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** The page goes, and what it holds is not seen until it has: that may be published text already. */
const hide = () => void (document.documentElement.style.visibility = 'hidden');
const OUT: WayOut = {
  ended: () => {
    hide();
    window.location.replace(PREVIEW_ENDED_PATH);
  },
  again: () => {
    hide();
    window.location.reload();
  },
};

/**
 * For a site's root layout, last in `<body>` (0.5.0): `<CmsPreview preview={(await cms().getBundle()).preview} />`.
 *
 * In a preview it shows the bar that says so and leads from a text to its field in the CMS. On the
 * published site it renders nothing. There it only looks whether this browser has a preview open: then the
 * page stands in the preview's place, because a deploy of the site has ended Next.js's draft mode, and the
 * browser goes to the page that says the preview has ended. The server reads no cookie for it, so pages
 * stay static.
 *
 * A tab goes there too when it is loaded again, or draws another page in itself, after another preview was opened in
 * another tab (0.5.1): the browser holds that one now, and this tab would show its own entry as it is published,
 * under the preview's bar (`holdToPreview`).
 */
export function CmsPreview({ preview }: { preview: BundlePreview | null | undefined }) {
  const shown = Boolean(preview);
  const openedFor = preview?.openedFor;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (shown) return holdToPreview(openedFor, OUT);
    if (isPreviewOpen()) OUT.ended();
    else forgetPreview();
    // A page the browser had kept, from before a preview was opened.
    const kept = (event: PageTransitionEvent) => void (event.persisted && isPreviewOpen() && OUT.again());
    window.addEventListener('pageshow', kept);
    return () => window.removeEventListener('pageshow', kept);
  }, [shown, openedFor]);

  if (!preview || !mounted) return null;
  return (
    <WithoutTheBar>
      <Suspense fallback={null}>
        <PreviewOverlay preview={preview} />
      </Suspense>
    </WithoutTheBar>
  );
}

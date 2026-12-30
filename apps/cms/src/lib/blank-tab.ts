export type PreviewTab = { navigate: (url: string) => void; close: () => void };

/**
 * A blank tab opened inside the click (so no popup blocker objects), cut loose from this page the
 * moment it exists: `opener = null` means the site that loads into it cannot script the page it came from.
 * (`noopener` in the features string would return no handle to navigate it later.) Null when the browser blocked it.
 */
export function openBlankTab(): PreviewTab | null {
  const w = window.open('about:blank', '_blank');
  if (!w) return null;
  try {
    w.opener = null;
  } catch {
    // Read-only in no browser we support; if it ever is, close rather than keep a reference.
    w.close();
    return null;
  }
  return { navigate: (url) => w.location.replace(url), close: () => w.close() };
}

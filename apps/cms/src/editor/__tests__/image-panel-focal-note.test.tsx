// @vitest-environment jsdom
// An image's panel in the entry form says when its focal point reaches the site: within minutes when
// the tenant's automatic releases are on (the form's tenant, as the page read the switch
// `shared_releases`), at the next publish when they are off or the page gave no answer.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('@/editor/media/preview-loader', () => ({ loadAssetPreview: vi.fn(async () => ({ ok: true, url: 'https://x.test/a.webp', defaultAlt: null, focalX: 0.2, focalY: 0.8 })) }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn(), pickerFilesAction: vi.fn(async () => ({ ok: true, files: [], hasMore: false })) }));

const { ImageControls } = await import('../form/fields/ImageField');
const { EditorTenantProvider } = await import('../form/tenant-context');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ASSET = '00000000-0000-4000-8000-0000000000a1';
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

/** The text of the panel's (i) about the focal point, for a form whose tenant is `tenant`. */
async function focalNote(tenant: { id: string; slug: string; autoReleases?: boolean }) {
  await act(async () =>
    root.render(
      <EditorTenantProvider value={tenant}>
        <ImageControls id="img" label="Mynd" required={false} value={{ _ref: ASSET, _kind: 'asset', alt: '' }} onChange={vi.fn()} panel />
      </EditorTenantProvider>,
    ),
  );
  const about = container.querySelector<HTMLButtonElement>(`button[aria-label="${t.editor.image.focalAbout}"]`);
  expect(about).not.toBeNull();
  await act(async () => about!.click());
  return document.body.textContent ?? '';
}

describe("an image's panel: when the focal point reaches the site", () => {
  it("within minutes, with the tenant's automatic releases on", async () => {
    const text = await focalNote({ id: 't', slug: 'acme', autoReleases: true });
    expect(text).toContain(t.editor.gallery.focalSharedSoon);
    expect(text).not.toContain(t.editor.gallery.focalShared);
  });

  it('at the next publish, with them off', async () => {
    const text = await focalNote({ id: 't', slug: 'acme', autoReleases: false });
    expect(text).toContain(t.editor.gallery.focalShared);
    expect(text).not.toContain(t.editor.gallery.focalSharedSoon);
  });

  it('at the next publish, when the page gave no answer', async () => {
    const text = await focalNote({ id: 't', slug: 'acme' });
    expect(text).toContain(t.editor.gallery.focalShared);
    expect(text).not.toContain(t.editor.gallery.focalSharedSoon);
  });
});

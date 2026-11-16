// A fake site for any module (worker tests): it renders the release the tenant's public pointer
// names, and on every path the module's checks name it shows the marker of each entry expected
// present there, with that release's content hash, as a site built on the SDK would. A path no check
// names answers 404. A verified webhook reloads the pointer, as a site's revalidation would.
import type { ModuleManifest } from '@litljomi/cms-schema';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyWebhook, type Bundle, type Pointer } from '@litljomi/cms-sdk';
import { publicUrl } from '../../../../../../tests/integration/src/clients.ts';
import { manualTypes, releaseView } from '../live-targets';
import { entryMarker, html, releaseMeta, startFakeSite, type FakeSite, type Page } from './fake-site';

export type BundleSite = FakeSite & {
  /** What the site renders now. */
  rendered: () => Bundle | null;
  /** When set, answers a GET in its place (undefined: render as usual). */
  override: ((path: string) => Page | 'hang' | undefined) | null;
};

export async function loadPublishedBundle(slug: string): Promise<Bundle | null> {
  const p = await fetch(publicUrl('delivery', `${slug}/current.json`), { cache: 'no-store' });
  if (!p.ok) return null;
  const pointer = (await p.json()) as Pointer;
  const b = await fetch(publicUrl('delivery', `${slug}/${pointer.bundle}`), { cache: 'no-store' });
  return b.ok ? ((await b.json()) as Bundle) : null;
}

/** The page a site built from `bundle` shows at `path` for `module`, or null when no check names the path. */
export function renderPath(module: ModuleManifest, bundle: Bundle, path: string): string | null {
  const view = releaseView(bundle, manualTypes(module));
  const markers: string[] = [];
  let named = false;
  for (const [type, list] of Object.entries(bundle.entries)) {
    const integration = Object.hasOwn(module.site, type) ? module.site[type] : undefined;
    if (!integration) continue;
    for (const e of list) {
      for (const check of integration.checks({ id: e.id, type, slug: e.slug, sortAt: e.sortAt }, view, null)) {
        if (check.path !== path) continue;
        named = true;
        if (check.expect === 'present') markers.push(entryMarker(e.id, e.contentHash));
      }
    }
  }
  return named ? html(releaseMeta(bundle.release), `<main>${markers.join('')}</main>`) : null;
}

export async function startBundleSite(module: ModuleManifest, secret: string): Promise<BundleSite> {
  let rendered = await loadPublishedBundle(module.tenant);
  const site = (await startFakeSite()) as BundleSite;
  site.override = null;
  site.rendered = () => rendered;
  site.handler = async (req) => {
    if (req.method === 'POST') {
      const ok = verifyWebhook({
        body: req.body,
        signature: String(req.headers[SIGNATURE_HEADER] ?? ''),
        timestamp: Number(req.headers[TIMESTAMP_HEADER]),
        secrets: [secret],
        nowSeconds: Math.floor(Date.now() / 1000),
      });
      if (!ok) return { status: 401, html: '{}' };
      rendered = await loadPublishedBundle(module.tenant);
      return { status: 200, html: '{"revalidated":true}' };
    }
    const answer = site.override?.(req.path);
    if (answer !== undefined) return answer;
    const page = rendered ? renderPath(module, rendered, req.path) : null;
    return page === null ? { status: 404, html: html('', '<h1>404</h1>') } : { status: 200, html: page };
  };
  return site;
}

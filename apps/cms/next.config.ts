import type { NextConfig } from 'next';
import { CMS_PAGES_SOURCE, LINK_PAGE_HEADERS, STATIC_SECURITY_HEADERS } from './src/lib/security-headers';
import { PHOTO_REQUEST_PATH } from './src/lib/photo-request';
import { SHARED_PREVIEW_PATH } from './src/lib/shared-preview';

const nextConfig: NextConfig = {
  // Workspace packages are TypeScript source; Next.js compiles them with the app.
  transpilePackages: ['@litljomi/cms-schema', '@litljomi/cms-sdk', '@litljomi/rich-text', '@litljomi/module-labak', '@litljomi/module-demo', '@litljomi/module-dld', '@litljomi/module-litljomi', '@litljomi/module-tort'],
  // pdfjs (LB-32) loads its worker module from its own folder at run time, which a bundled copy
  // can't; pdf-lib is loaded by the bounded first reading's worker thread (lib/public-pdf.ts). The
  // server requires both from node_modules, so both are in the function's files.
  serverExternalPackages: ['pdfjs-dist', '@cantoo/pdf-lib'],
  // The Content-Security-Policy is per response, so it is sent by the proxy (src/proxy.ts).
  // Of two that name the same header the later one stands.
  headers: async () => [
    { source: CMS_PAGES_SOURCE, headers: STATIC_SECURITY_HEADERS },
    { source: SHARED_PREVIEW_PATH, headers: LINK_PAGE_HEADERS },
    { source: PHOTO_REQUEST_PATH, headers: LINK_PAGE_HEADERS },
  ],
  // „Tölfræði“'s first address, kept for bookmarks and links: the page itself only, its `?dagar=`
  // passed on as Next.js passes every query. Checked before the proxy, it only changes the address
  // and is the same for any tenant, so it says nothing; the page it leads to checks the session and
  // the membership as always. Its read route's first address (`tolfraedi/gogn`) is not redirected:
  // see analytics/data/route.ts.
  redirects: async () => [{ source: '/t/:tenant/tolfraedi', destination: '/t/:tenant/analytics', permanent: true }],
  // `next dev` would otherwise write an AGENTS.md here when it detects a coding agent. CLAUDE.md
  // points agents to the version-matched docs instead.
  agentRules: false,
};

export default nextConfig;

import type { NextConfig } from 'next';
import { CMS_PAGES_SOURCE, STATIC_SECURITY_HEADERS } from './src/lib/security-headers';

const nextConfig: NextConfig = {
  // Workspace packages are TypeScript source; Next.js compiles them with the app.
  transpilePackages: ['@litljomi/cms-schema', '@litljomi/cms-sdk', '@litljomi/rich-text', '@litljomi/module-labak', '@litljomi/module-demo', '@litljomi/module-dld', '@litljomi/module-tort'],
  // pdfjs (LB-32) loads its worker module from its own folder at run time, which a bundled copy
  // can't; pdf-lib is loaded by the bounded first reading's worker thread (lib/public-pdf.ts). The
  // server requires both from node_modules, so both are in the function's files.
  serverExternalPackages: ['pdfjs-dist', '@cantoo/pdf-lib'],
  // The Content-Security-Policy is per response, so it is sent by the proxy (src/proxy.ts).
  headers: async () => [{ source: CMS_PAGES_SOURCE, headers: STATIC_SECURITY_HEADERS }],
  // `next dev` would otherwise write an AGENTS.md here when it detects a coding agent. CLAUDE.md
  // points agents to the version-matched docs instead.
  agentRules: false,
};

export default nextConfig;

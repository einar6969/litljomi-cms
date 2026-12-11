import type { NextConfig } from 'next';

// Remote images come from the public media bucket and nowhere else (docs/operations.md, section 2, Site 2).
const mediaHost = process.env['CMS_MEDIA_HOST'];
if (!mediaHost) throw new Error('CMS_MEDIA_HOST is not set');

const config: NextConfig = {
  transpilePackages: ['@litljomi/cms-sdk', '@litljomi/rich-text'],
  // No AGENTS.md from `next dev` (see apps/cms/next.config.ts).
  agentRules: false,
  images: { remotePatterns: [{ protocol: 'https', hostname: mediaHost, pathname: '/storage/v1/object/public/media-public/**', search: '' }] },
};

export default config;

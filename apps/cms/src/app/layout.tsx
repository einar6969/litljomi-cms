import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { t } from '@/i18n/is';
import { publicOrigin } from '@/lib/public-origin';
import './globals.css';
import shareImage from './share-image.png';

// What a shared link to the CMS shows. The image is imported, so it is served under
// /_next/static/media/, which the proxy (src/proxy.ts) does not match: a link-preview crawler has no
// session. `metadataBase` makes its URL absolute.
const shared = [{ url: shareImage.src, width: shareImage.width, height: shareImage.height, alt: t.app.title }];

export const metadata: Metadata = {
  metadataBase: publicOrigin(),
  title: t.app.title,
  openGraph: { type: 'website', title: t.app.title, images: shared },
  twitter: { card: 'summary_large_image', title: t.app.title, images: shared },
};

// Every page is rendered per request, so each gets its response's nonce: a page built ahead of time
// would have none, and the Content-Security-Policy (src/proxy.ts) would block its inline scripts.
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="is">
      <body>{children}</body>
    </html>
  );
}

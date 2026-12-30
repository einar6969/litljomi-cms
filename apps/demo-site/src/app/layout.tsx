import type { ReactNode } from 'react';
import { CmsPreview, CmsReleaseMarker } from '@litljomi/cms-sdk';
import { cms } from '../lib/cms';
import { NoticeBand, type NoticeBandItem } from './notice-band';

export default async function RootLayout({ children }: { children: ReactNode }) {
  const client = cms();
  const [{ release, preview }, [band]] = await Promise.all([client.getBundle(), client.getEntries<NoticeBandItem['data']>('notice-band')]);
  return (
    <html lang="is">
      <head>
        <CmsReleaseMarker release={release} />
      </head>
      <body>
        {band ? <NoticeBand band={band} /> : null}
        {children}
        <CmsPreview preview={preview} />
      </body>
    </html>
  );
}

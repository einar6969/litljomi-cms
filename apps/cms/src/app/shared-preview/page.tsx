import type { Metadata } from 'next';
import { t } from '@/i18n/is';
import { pageTitle } from '@/lib/page-title';
import { AuthFrame } from '@/ui/AuthFrame';
import { SharedPreviewReader } from './SharedPreviewReader';

export const metadata: Metadata = { title: pageTitle(t.sharedPreview.reader.title), robots: { index: false, follow: false }, referrer: 'no-referrer' };

/**
 * A shared preview's page (architecture §7.5), for somebody without an account (lib/auth/routing.ts). It is the
 * same for everybody and reads nothing: the link's key is in the fragment, which only the browser has, and
 * what the link shows is asked for with it from there. So a program that opens the address learns nothing and
 * does nothing.
 */
export default function SharedPreviewPage() {
  return (
    <AuthFrame>
      <SharedPreviewReader />
    </AuthFrame>
  );
}

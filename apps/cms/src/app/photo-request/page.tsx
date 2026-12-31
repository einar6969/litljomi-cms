import type { Metadata } from 'next';
import { t } from '@/i18n/is';
import { pageTitle } from '@/lib/page-title';
import { AuthFrame } from '@/ui/AuthFrame';
import { PhotoRequestPage } from './PhotoRequestPage';

export const metadata: Metadata = { title: pageTitle(t.photoRequests.sender.title), robots: { index: false, follow: false }, referrer: 'no-referrer' };

/**
 * A photo request's page (architecture §8.1), for somebody without an account (lib/auth/routing.ts). As a shared
 * preview's: the same for everybody, and it reads nothing. The link's key is in the fragment, which only the
 * browser has, and what is asked is read with it from there.
 */
export default function Page() {
  return (
    <AuthFrame>
      <PhotoRequestPage />
    </AuthFrame>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { t } from '@/i18n/is';
import { pageTitle } from '@/lib/page-title';
import { linkButtonClasses } from '@/ui/Button';
import { Wordmark } from '@/ui/Wordmark';

export const metadata: Metadata = { title: pageTitle(t.notFound.title) };

export default function NotFound() {
  return (
    <div className="msg">
      <Wordmark />
      <main className="msg-b">
        <h1>{t.notFound.title}</h1>
        <Link href="/" className={linkButtonClasses('secondary')}>
          {t.notFound.back}
        </Link>
      </main>
    </div>
  );
}

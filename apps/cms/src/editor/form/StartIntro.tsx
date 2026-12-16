'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { openSingletonAction } from '@/app/(editor)/t/[tenant]/actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';

/** In the place of an introduction that has no entry yet: creates it when asked, never by being shown (§10.1). */
export function StartIntro({ tenantSlug, type, label }: { tenantSlug: string; type: string; label: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [failed, setFailed] = useState(false);
  const start = async () => {
    setFailed(false);
    setAsking(true);
    const result = await openSingletonAction(tenantSlug, type).catch(() => ({ ok: false as const }));
    setAsking(false);
    if (result.ok) startRefresh(() => router.refresh());
    else setFailed(true);
  };
  return (
    <section className="intro intro-none" aria-label={label}>
      <h2 className="intro-name">{label}</h2>
      <p className="text-muted">{t.intro.none}</p>
      <Button size="sm" disabled={asking || refreshing} onClick={() => void start()}>
        {t.intro.start}
      </Button>
      {failed ? (
        <Notice tone="error" role="alert">
          {t.singleton.openFailed}
        </Notice>
      ) : null}
    </section>
  );
}

/** An introduction that can't be edited here (its draft needs updating first, or it could not be read): the way to its own page. */
export function IntroNotOpen({ label, href }: { label: string; href: string }) {
  return (
    <section className="intro intro-none" aria-label={label}>
      <h2 className="intro-name">{label}</h2>
      <Link href={href} className="btn btn-line btn-sm">
        {t.intro.open}
      </Link>
    </section>
  );
}

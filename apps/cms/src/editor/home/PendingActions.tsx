'use client';

import Link from 'next/link';
import { t } from '@/i18n/is';
import { PlaceholderQuestion } from '@/editor/publish/PlaceholderQuestion';
import { usePreview } from '@/editor/publish/PreviewButton';
import { usePublication } from '@/editor/publish/use-publication';

const NEVER_UNSAVED = () => false;

/**
 * „Forskoða“ and „Birta“ for one waiting entry on the start page: the entry page's own preview and
 * publication (`usePreview`, `usePublication`), so a publish from here is the same request, read until
 * its state is final, with the same steps. A refusal is said in its short form with the way to the
 * entry, whose own page names each field to fix. A publish that asks first (WR-17) asks here as well.
 */
export function PendingActions({
  tenantId,
  entryId,
  href,
  version,
  publishedVersion,
}: {
  tenantId: string;
  entryId: string;
  href: string;
  version: number;
  publishedVersion: number | null;
}) {
  const preview = usePreview({ entryId, unsaved: NEVER_UNSAVED, version });
  const pub = usePublication({ entryId, version, initiallyPublished: true, publishedVersion, fieldLabels: {}, tenantId });
  const tone = pub.state?.tone;
  const refused = tone === 'error';
  const done = pub.published && !pub.changed && tone === 'ok';
  // Published, and the sweep proves it on the site (a later release's content, stage 2b): nothing is
  // left to publish, so the state is said, not „Birta“ again.
  const proving = pub.published && !pub.changed && pub.state?.reconciling === true;
  const showState = pub.inFlight || refused || done || proving;
  // Until its commit a request holds the actions back; after it, a delivery being proven or retried is a
  // state, and nothing is offered: the row's own publish made the draft the published one. „Birta“
  // comes back beside that state only when the published version read at the commit differs from the
  // row's (another tab published a newer version meanwhile, stage 6). An entry already being proven
  // when the start page was read gets no actions here at all (HomeView's `canPublish`).
  return (
    <div className="home-acts">
      {showState ? (
        <span className={`home-step home-step-${refused ? 'error' : done ? 'ok' : 'on'}`} role="status">
          <span className="home-step-dot" aria-hidden="true" />
          {refused ? t.publish.invalid.replace(/:\s*$/, '') : pub.label}
        </span>
      ) : null}
      {refused ? (
        <Link href={href} className="btn btn-line btn-sm" prefetch={false}>
          {t.home.open}
        </Link>
      ) : done || proving || pub.publishing || (pub.inFlight && !pub.changed) ? null : (
        <>
          <button type="button" className="btn btn-line btn-sm" disabled={preview.busy} onClick={() => void preview.open()}>
            {t.preview.open}
          </button>
          <button type="button" className="btn btn-go btn-sm" onClick={(e) => void pub.publishNow(e.currentTarget)}>
            {t.publish.publish}
          </button>
        </>
      )}
      {preview.notice || pub.notice ? <span className="home-act-note">{preview.notice ?? pub.notice}</span> : null}
      {/* WR-17: the server looks over the saved draft, so the question is asked here too, where there is no form;
          its other choice opens the entry at the first place. */}
      <PlaceholderQuestion publication={pub} href={href} />
    </div>
  );
}

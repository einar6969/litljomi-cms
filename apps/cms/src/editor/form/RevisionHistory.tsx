'use client';

import { useEffect, useState } from 'react';
import { restoreRevisionAction, type RestoreRevisionResult } from '@/app/(editor)/t/[tenant]/actions';
import { t } from '@/i18n/is';
import { formatDate, formatDateTime, formatTime } from '@/lib/icelandic-date';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import { RESTORED_PARAM, type Publisher, type RevisionSummary } from '../revisions';
import { loadPublishers } from './publisher-loader';

/** What the history says of each account that published, by its id: a name, or the words for one without. */
export type PublisherNames = ReadonlyMap<string, string>;

type Props = {
  tenantSlug: string;
  entryId: string;
  /** Published revisions, newest first (the page reads them from `api.revision_list`). */
  revisions: readonly RevisionSummary[];
  /** The names read so far. The form keeps them, so the panel opens with them the next time. */
  names: PublisherNames;
  onNames: (names: PublisherNames) => void;
  /** The draft version the editor last saw (the autosave's): the restore expects it. */
  version: number;
  /** True while the form cannot save on top of what it has (a save conflict, a lost session). */
  disabled?: boolean;
  /** True while an edit is not yet saved: a restore now would race the autosave. */
  hasUnsaved: () => boolean;
  restore?: (entryId: string, revisionId: string, version: number) => Promise<RestoreRevisionResult>;
  /** After a restore the page is read again, so the form shows the restored draft. */
  onRestored?: () => void;
  readPublishers?: (tenantSlug: string, entryId: string) => Promise<Publisher[] | null>;
  /** Told while a restore is on its way, so its panel stays open for the answer. */
  onBusyChange?: (busy: boolean) => void;
};

type State =
  | { kind: 'idle' }
  | { kind: 'confirm'; id: string }
  | { kind: 'restoring'; id: string }
  | { kind: 'unsaved' | 'conflict' | 'signed_out' | 'failed' | 'cannot' | 'done' };

/** Opens the entry page again with the restored marker, so the page reads the new draft and says so. */
function reopenRestored() {
  const url = new URL(window.location.href);
  url.searchParams.set(RESTORED_PARAM, '1');
  window.location.assign(url.toString());
}

/**
 * The entry's revision history (spec §5.5; plan M2-16): its published revisions, newest first,
 * with when and who, the one on the site marked. Restoring one copies
 * its data, upcast to the current version, into the draft as a normal versioned save (on the
 * server); nothing is published until the editor publishes. A restore waits for unsaved edits, and
 * asks first, because it replaces the draft. Shown in the history panel (EntryChrome), under the
 * publication's state.
 *
 * It is mounted as the panel opens, and only then asks who the others are; when the reader published
 * them all, or the form has the names, it asks nothing. A read that fails says „Annar ritstjóri“, and
 * the next opening asks again.
 */
export function RevisionHistory({ tenantSlug, entryId, revisions, names, onNames, version, disabled = false, hasUnsaved, restore = restoreRevisionAction, onRestored = reopenRestored, readPublishers = loadPublishers, onBusyChange }: Props) {
  const h = t.editor.history;
  const [state, setState] = useState<State>({ kind: 'idle' });
  const busy = state.kind === 'restoring' || state.kind === 'done';
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  const unnamed = revisions.some((r) => !r.mine && !names.has(r.by));
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    if (!unnamed) return;
    void readPublishers(tenantSlug, entryId).then((publishers) => {
      if (publishers === null) return setUnread(true);
      const said = new Map(publishers.map((p) => [p.id, p.litljomi ? h.byLitljomi : (p.name ?? h.byOther)]));
      onNames(new Map(revisions.map((r) => [r.by, said.get(r.by) ?? h.byOther])));
    });
  }, [unnamed, revisions, readPublishers, tenantSlug, entryId, onNames, h]);
  // Until the names are read the line keeps its height, empty.
  const publisher = (r: RevisionSummary) => (r.mine ? h.byMe : (names.get(r.by) ?? (unread ? h.byOther : '\u00a0')));

  const ask = (id: string) => setState(hasUnsaved() ? { kind: 'unsaved' } : { kind: 'confirm', id });

  const run = async (id: string) => {
    if (hasUnsaved()) return setState({ kind: 'unsaved' });
    setState({ kind: 'restoring', id });
    let result: RestoreRevisionResult;
    try {
      result = await restore(entryId, id, version);
    } catch {
      result = { ok: false, code: 'error' };
    }
    if (result.ok) {
      setState({ kind: 'done' });
      onRestored();
      return;
    }
    switch (result.code) {
      case 'version_conflict':
        return setState({ kind: 'conflict' });
      case 'auth':
        return setState({ kind: 'signed_out' });
      case 'upcast_failed':
      case 'invalid':
        return setState({ kind: 'cannot' });
      default:
        return setState({ kind: 'failed' });
    }
  };

  // The newest first, as they come; a day is named once, over its publications.
  const days: { date: string; revisions: RevisionSummary[] }[] = [];
  for (const r of revisions) {
    const date = formatDate(r.committedAt);
    const last = days.at(-1);
    if (last?.date === date) last.revisions.push(r);
    else days.push({ date, revisions: [r] });
  }

  return (
    <section aria-label={h.title} className="hist">
      {revisions.length === 0 ? (
        <p className="text-sm text-muted">{h.empty}</p>
      ) : (
        days.map((day) => (
          <div key={day.date} className="hist-day">
            <h3>{day.date}</h3>
            <ol>
              {day.revisions.map((r) => (
                <li key={r.id} data-testid="revision" className="rev">
                  <time className="num" dateTime={r.committedAt}>
                    {formatTime(r.committedAt)}
                  </time>
                  <div className="rev-what">
                    <p className="rev-by" data-testid="revision-by">
                      {publisher(r)}
                    </p>
                    {r.current ? <StatusBadge tone="ok">{h.current}</StatusBadge> : null}
                  </div>
                  <button type="button" className="icbtn rev-restore" aria-label={`${h.restore}: ${formatDateTime(r.committedAt)}`} title={h.restore} disabled={disabled || busy} onClick={() => ask(r.id)}>
                    <Icon name="restore" />
                  </button>
                  {state.kind === 'confirm' && state.id === r.id ? (
                    <div className="rev-ask">
                      <p className="text-sm">{h.confirm}</p>
                      <div className="acts">
                        <Button variant="ink" size="sm" disabled={disabled} onClick={() => void run(r.id)}>
                          {h.confirmRestore}
                        </Button>
                        <Button size="sm" onClick={() => setState({ kind: 'idle' })}>
                          {h.cancel}
                        </Button>
                      </div>
                    </div>
                  ) : state.kind === 'restoring' && state.id === r.id ? (
                    <p className="rev-ask text-sm text-muted">{h.restoring}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        ))
      )}
      <Outcome kind={state.kind} />
    </section>
  );
}

function Outcome({ kind }: { kind: State['kind'] }) {
  const h = t.editor.history;
  switch (kind) {
    case 'unsaved':
      return <Notice role="alert">{h.unsaved}</Notice>;
    case 'conflict':
      return (
        <Notice as="div" tone="error" role="alert">
          <strong>{t.editor.conflict}</strong>
          <Button size="sm" onClick={() => window.location.reload()}>
            {t.editor.reload}
          </Button>
        </Notice>
      );
    case 'signed_out':
      return (
        <Notice as="div" tone="error" role="alert">
          <strong>{t.editor.signedOut}</strong>
          <a href="/login" target="_blank" rel="noreferrer">
            {t.editor.signIn}
          </a>
        </Notice>
      );
    case 'failed':
      return (
        <Notice tone="error" role="alert">
          {h.failed}
        </Notice>
      );
    case 'cannot':
      return (
        <Notice tone="error" role="alert">
          {h.cannot}
        </Notice>
      );
    default:
      return null;
  }
}

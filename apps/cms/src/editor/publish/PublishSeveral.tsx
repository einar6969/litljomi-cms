'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { requestPublishSeveralAction, type SeveralAnswer } from '@/app/(editor)/t/[tenant]/publish-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button, linkButtonClasses } from '@/ui/Button';
import { StatusBadge } from '@/ui/StatusBadge';
import { publishRefusalOf } from '../friction';
import { usePolled } from '../media/use-polled';
import { reportPublishRefused } from '../report-friction';
import { countOutcomes, MAX_AT_ONCE, outcomeOf, publishLabel, rankOf, severalHeading, unprovenLine, type Asked, type Outcome, type SeveralEntry } from './several';
import { PUBLICATION_STATUS_COLUMNS, type PublicationStatusRow } from './status';

type Rows = Readonly<Record<string, PublicationStatusRow>>;
const NO_ROWS: Rows = {};

type Props = {
  tenantId: string;
  entries: readonly SeveralEntry[];
  /** The line under „Tilbúnar til birtingar“: what is in the drafts. */
  readyBody: string;
  /** What was done in an entry, after its type („4 alt-textar“). */
  note?: (entryId: string) => string | null;
  /** A picture for an entry, by its id. */
  thumbs?: Readonly<Record<string, string>>;
  publish?: typeof requestPublishSeveralAction;
  loadStatus?: (tenantId: string, entryIds: readonly string[]) => Promise<Rows>;
};

/** The entries' rows of `api.publication_status`, read with the editor's own session (RLS). */
async function loadStatuses(tenantId: string, entryIds: readonly string[]): Promise<Rows> {
  const { data, error } = await createBrowserEditorClient().from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('tenant_id', tenantId).in('entry_id', [...entryIds]);
  if (error) throw new Error(`publication_status: ${error.code}`);
  return Object.fromEntries(((data ?? []) as unknown as PublicationStatusRow[]).map((row) => [row.entry_id, row]));
}

function askedOf(answer: SeveralAnswer['answer']): Asked {
  if ('requestId' in answer) return answer;
  if ('asks' in answer) return { refused: t.publish.several.asks };
  switch (answer.error) {
    case 'version_conflict':
      return { refused: t.publish.several.changed };
    case 'auth':
      return { refused: t.editor.signedOut };
    case 'tenant_inactive':
      return { refused: t.tenant.inactiveBody };
    case 'error':
      return { unknown: t.publish.several.unknown };
    default:
      return { refused: t.publish.requestFailed };
  }
}

/**
 * Entries to publish together, and what became of each (decision 116.5 to 116.7). Those with nothing waiting but
 * what the editor has just done stand under „Tilbúnar til birtingar“, chosen; those with other
 * unpublished changes, and those not on the site, stand apart and are opened, never published from here.
 *
 * Each is asked for by itself and holds back none of the others. Then the list says of every entry what is
 * known of it, and no more (§7.4): „Á leiðinni“ until its own proof, „Á vefnum“ from then on, and a
 * refused one first, in red, with why. The heading counts each kind by itself.
 */
export function PublishSeveral({ tenantId, entries, readyBody, note, thumbs = {}, publish = requestPublishSeveralAction, loadStatus = loadStatuses }: Props) {
  const s = t.publish.several;
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [sent, setSent] = useState<readonly string[]>([]);
  const [asked, setAsked] = useState<ReadonlyMap<string, Asked>>(new Map());
  const [run, setRun] = useState(0);
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const ready = entries.filter((e) => e.group === 'ready' && !sent.includes(e.id));
  const chosen = ready.filter((e) => !left.has(e.id));
  const requested = [...asked].filter(([, a]) => 'requestId' in a).map(([id]) => id);
  const outcomesOf = (rows: Rows) => entries.filter((e) => sent.includes(e.id)).map((entry) => ({ entry, outcome: outcomeOf(asked.get(entry.id), rows[entry.id], entry.fieldLabels) }));
  const { value: rows, failed } = usePolled<Rows>(() => (requested.length === 0 ? Promise.resolve(NO_ROWS) : loadStatus(tenantId, requested)), {
    run,
    initial: NO_ROWS,
    pace: (read) => (outcomesOf(read).some(({ outcome }) => outcome.kind === 'pending') ? 'soon' : false),
  });
  const results = outcomesOf(rows).sort((a, b) => rankOf(a.outcome) - rankOf(b.outcome));

  const counts = countOutcomes(results.map((r) => r.outcome));
  const said = severalHeading(counts);
  const unproven = unprovenLine(counts);

  // A publish the worker refused is counted once (SV-10), as the entry's own page counts it.
  const counted = useRef(new Set<string>());
  useEffect(() => {
    for (const [id, answer] of asked) {
      const row = rows[id];
      if (!row || !('requestId' in answer) || row.request_id !== answer.requestId || counted.current.has(row.request_id)) continue;
      const reason = publishRefusalOf(row);
      if (reason === null) continue;
      counted.current.add(row.request_id);
      reportPublishRefused(reason);
    }
  }, [rows, asked]);

  // The button that sent them may be gone, after each send: the results' heading takes the focus.
  const any = sent.length > 0;
  useEffect(() => {
    if (any) heading.current?.focus();
  }, [sent.length]);

  const send = async () => {
    if (busy.current || chosen.length === 0) return;
    busy.current = true;
    const going = chosen;
    setSent((ids) => [...ids, ...going.map((e) => e.id)]);
    for (let i = 0; i < going.length; i += MAX_AT_ONCE) {
      const some = going.slice(i, i + MAX_AT_ONCE);
      const answer = await publish(some.map(({ id, version }) => ({ id, version }))).catch(() => null);
      const byId = new Map(answer !== null && !('error' in answer) ? answer.map((a) => [a.id, askedOf(a.answer)] as const) : []);
      const none = askedOf(answer !== null && 'error' in answer ? answer : { error: 'error' });
      setAsked((before) => new Map([...before, ...some.map((e) => [e.id, byId.get(e.id) ?? none] as const)]));
    }
    busy.current = false;
    setRun((n) => n + 1);
  };

  const row = (entry: SeveralEntry, sub: ReactNode, end: ReactNode, check?: ReactNode) => {
    const thumb = thumbs[entry.id];
    return (
      <li key={entry.id} data-entry={entry.id}>
        {check}
        {thumb ? <img src={thumb} alt="" /> : null}
        <span className="sev-t">
          <b className={entry.title ? undefined : 'text-muted'}>{entry.title ?? t.entries.untitled}</b>
          {sub}
        </span>
        {end}
      </li>
    );
  };
  const about = (entry: SeveralEntry) => <span className="help">{[entry.typeLabel, note?.(entry.id)].filter(Boolean).join(' · ')}</span>;
  const open = (entry: SeveralEntry) => (
    <Link href={entry.href} className={linkButtonClasses('secondary', 'sm')} aria-label={`${s.open}: ${entry.title ?? t.entries.untitled}`}>
      {s.open}
    </Link>
  );
  const apart = (group: 'more' | 'unpublished', title: string, body: string) => {
    const some = entries.filter((e) => e.group === group);
    return some.length === 0 ? null : (
      <section className="card sev" data-testid={`several-${group}`}>
        <h2>{title}</h2>
        <p className="help">{body}</p>
        <ul className="sev-list">{some.map((entry) => row(entry, about(entry), open(entry)))}</ul>
      </section>
    );
  };

  return (
    <>
      {any ? (
        <section className="card sev" data-testid="several-results">
          <div aria-live="polite">
            <h2 ref={heading} tabIndex={-1}>
              {said}
            </h2>
            {unproven !== null && unproven !== said && counts.asking === 0 ? <p className="sev-warn">{unproven}</p> : null}
          </div>
          {failed ? <p className="help">{t.publish.statusUnavailable}</p> : null}
          <ul className="sev-list">
            {results.map(({ entry, outcome }) =>
              outcome.kind === 'refused'
                ? row(entry, <span className="err">{`${outcome.reason} ${s.unchanged}`}</span>, open(entry))
                : outcome.kind === 'unproven'
                  ? row(entry, <span className="sev-warn">{outcome.reason}</span>, open(entry))
                  : row(entry, about(entry), pill(outcome)),
            )}
          </ul>
        </section>
      ) : null}
      {ready.length > 0 ? (
        <section className="card sev" data-testid="several-ready">
          <h2>{s.ready}</h2>
          <p className="help">{readyBody}</p>
          <ul className="sev-list">
            {ready.map((entry) =>
              row(
                entry,
                about(entry),
                null,
                <input
                  type="checkbox"
                  aria-label={s.pick.replace('{title}', () => entry.title ?? t.entries.untitled)}
                  checked={!left.has(entry.id)}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setLeft((ids) => new Set(on ? [...ids].filter((id) => id !== entry.id) : [...ids, entry.id]));
                  }}
                />,
              ),
            )}
          </ul>
          <div className="sev-acts">
            <Button variant="primary" disabled={chosen.length === 0} onClick={() => void send()}>
              {publishLabel(chosen.length)}
            </Button>
          </div>
        </section>
      ) : null}
      {apart('more', s.more, s.moreBody)}
      {apart('unpublished', s.unpublished, s.unpublishedBody)}
    </>
  );
}

const pill = (outcome: Outcome) =>
  outcome.kind === 'live' ? <StatusBadge tone="ok">{t.library.usage.live}</StatusBadge> : <StatusBadge tone="pending">{outcome.kind === 'asking' ? t.publish.publishing : t.library.usage.pending}</StatusBadge>;

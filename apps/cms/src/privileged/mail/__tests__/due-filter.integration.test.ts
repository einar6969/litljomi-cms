// The database lists only the publishes whose state calls for a mail (`due` in api.editor_mail_due,
// 20261229120000_editor_mail.sql), and the worker reads the state again with the page's own code
// (`publishMailState` over `displayState`). A state the SQL leaves out is a mail nobody misses until an
// editor does, so the two are held together here: the deployed function's own condition, over every
// combination of the columns, against what the TypeScript says of the same row.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeAll, ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import type { PublicationStatusRow } from '@/editor/publish/status';
import { mailIsDue, publishMailState, type PublishMailKind } from '../publish-mail';

vi.mock('server-only', () => ({}));
afterAll(closeAll);

const ID = '00000000-0000-4000-8000-000000000001';
const BOTH = [false, true];
type Row = Required<PublicationStatusRow>;
/** The columns that differ, each with every value it can have. One the type gains must be placed here or below. */
const VARIED: Pick<{ [K in keyof Row]: readonly Row[K][] }, 'release_status' | 'omitted' | 'retries_exhausted' | 'live_retrying' | 'nothing_checked' | 'content_proof'> = {
  release_status: [null, 'building', 'delivered', 'failed'],
  omitted: BOTH,
  retries_exhausted: BOTH,
  live_retrying: BOTH,
  nothing_checked: BOTH,
  content_proof: [null, 'pending', 'unconfirmed'],
};
type Counts = Pick<Row, 'site_count' | 'sites_notified' | 'sites_live_ok' | 'sites_not_confirmed' | 'sites_check_pending' | 'sites_check_unconfirmed'>;
const FIXED: Omit<Row, keyof typeof VARIED | keyof Counts> = {
  request_id: ID, tenant_id: ID, entry_id: ID, latest_request_id: ID, action: 'publish', latest_action: 'publish', status: 'committed',
  error: null, requested_at: '2026-12-29T10:00:00Z', content_requested_at: '2026-12-29T10:00:00Z', release_number: 1, missing_assets: null,
};

const upTo = (n: number) => Array.from({ length: n + 1 }, (_, i) => i);
/** Every way up to two sites can stand: confirmed, not confirmed (some by the check of an entry from before the site), or neither yet. */
const COUNTS: Counts[] = upTo(2).flatMap((site_count) =>
  upTo(site_count).flatMap((sites_notified) =>
    upTo(site_count).flatMap((sites_live_ok) =>
      upTo(site_count - sites_live_ok).flatMap((sites_not_confirmed) =>
        upTo(sites_not_confirmed).flatMap((sites_check_pending) =>
          upTo(sites_not_confirmed - sites_check_pending).map((sites_check_unconfirmed) => ({ site_count, sites_notified, sites_live_ok, sites_not_confirmed, sites_check_pending, sites_check_unconfirmed })),
        ),
      ),
    ),
  ),
);
const combine = (keys: (keyof typeof VARIED)[]): Partial<Row>[] =>
  keys.reduce<Partial<Row>[]>((rows, key) => rows.flatMap((row) => VARIED[key].map((value) => ({ ...row, [key]: value }))), [{}]);
const ROWS = COUNTS.flatMap((counts) => combine(Object.keys(VARIED) as (keyof typeof VARIED)[]).map((varied) => ({ ...FIXED, ...counts, ...varied }) as Row));
const KINDS: PublishMailKind[] = ['publish_unconfirmed', 'publish_resolved'];

describe('what the database lists is what the worker would send', () => {
  it('for both mails, in every combination of the columns; a tenant with no active site is never listed', async () => {
    const [fn] = await ownerQuery<{ body: string }>(`select prosrc as body from pg_proc where oid = 'api.editor_mail_due(timestamptz, int)'::regprocedure`);
    // From the lateral that names the two facts to the ordering: the whole condition, as it is deployed.
    const condition = /cross join lateral \(\s*select p\.release_status[\s\S]*?(?=\s*order by turn\b)/.exec(fn!.body)?.[0];
    expect(condition, 'the condition of `due` in api.editor_mail_due').toBeDefined();

    const asked = ROWS.flatMap((row) => KINDS.map((mail) => ({ mail, row })));
    const listed = await ownerQuery<{ n: number }>(
      `select p.n from jsonb_to_recordset($1::jsonb) as p (n int, mail text, release_status text, omitted boolean, site_count int, sites_live_ok int,
         sites_not_confirmed int, retries_exhausted boolean, sites_check_pending int, sites_check_unconfirmed int, nothing_checked boolean, content_proof text)
       ${condition}`,
      [JSON.stringify(asked.map(({ mail, row }, n) => ({ n, mail, ...row })))],
    );
    const inSql = new Set(listed.map(({ n }) => n));
    const differ = asked.filter(({ mail, row }, n) => (row.site_count > 0 && mailIsDue(mail, publishMailState(row))) !== inSql.has(n));
    expect(differ.slice(0, 3)).toEqual([]);
    expect(asked.length).toBeGreaterThan(10_000);
    for (const mail of KINDS) expect(asked.some((a, n) => a.mail === mail && inSql.has(n)), mail).toBe(true);
  });
});

// A14: pgTAP impersonation (role plus request.jwt.claims inside a transaction,
// spec §8.5) reproduces PostgREST (spec §11.1; plan Task 12). Fourteen
// representative allow and deny cases from Tasks 5–11 run twice: through the
// Data API with a real session or key, and through a database connection
// impersonating the same role the way the pgTAP helpers and PostgREST do. Both
// outcomes are reduced to the same shape and must be equal. The SQL side rolls
// back; the REST side commits (it creates throwaway entries).
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonClient, editorClient, secretClient } from './clients.ts';
import { DEMO_SITE, TENANT, type PersonaName } from './fixtures.ts';
import { closeAll, closeClient, ownerQuery, pgAs } from './sql.ts';

type Caller = PersonaName | 'anon' | 'service';
type Outcome = { ok: true; value: unknown } | { ok: false; code: string | undefined; message: string | undefined };
type Context = { labakEntry: string; demoEntry: string; demoCopy: string };
type Case = {
  name: string;
  as: Caller;
  expected: Outcome;
} & (
  | {
      rpc: string;
      args: (ctx: Context) => Record<string, unknown>;
      shape?: (value: unknown) => unknown;
      /** The function returns a set (PostgREST answers with an array of rows). */
      setof?: boolean;
    }
  | { view: string; column: string }
);

const denied = (code: string, message: string): Outcome => ({ ok: false, code, message });
const uuidShape = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v) ? 'uuid' : v);
const draftArgs = (entry: string) => ({
  p_entry_id: entry, p_expected_version: 1, p_data: { title: 'x' }, p_schema_version: 1, p_title: 'x', p_sort_at: null,
});

const createArgs = (tenant: string) => ({
  p_tenant_id: tenant, p_type: 'news', p_creation_key: randomUUID(), p_data: { title: 'x' }, p_schema_version: 1, p_title: 'x', p_sort_at: null, p_preview_detail: null,
});

const PARITY_CASES: Case[] = [
  { name: 'editor creates an entry in its tenant', as: 'editor_labak', rpc: 'create_entry',
    args: () => ({ p_tenant_id: TENANT.labak, p_type: 'news' }), shape: uuidShape, expected: { ok: true, value: 'uuid' } },
  { name: 'editor creates an entry in another tenant', as: 'editor_labak', rpc: 'create_entry',
    args: () => ({ p_tenant_id: TENANT.demo, p_type: 'news' }), expected: denied('P0001', 'not_found') },
  { name: 'outsider creates an entry', as: 'outsider', rpc: 'create_entry',
    args: () => ({ p_tenant_id: TENANT.labak, p_type: 'news' }), expected: denied('P0001', 'not_found') },
  // An entry made with its first draft (20261230110000), by the same rules as create_entry.
  { name: 'editor makes an entry with its draft in its tenant', as: 'editor_labak', rpc: 'create_entry_with_draft',
    args: () => createArgs(TENANT.labak), shape: (v) => ({ ...(v as object), entry_id: uuidShape((v as { entry_id: unknown }).entry_id) }),
    expected: { ok: true, value: { entry_id: 'uuid', version: 1, created: true } } },
  { name: 'editor makes one in another tenant', as: 'editor_labak', rpc: 'create_entry_with_draft',
    args: () => createArgs(TENANT.demo), expected: denied('P0001', 'not_found') },
  { name: 'revoked member makes one', as: 'revoked', rpc: 'create_entry_with_draft',
    args: () => createArgs(TENANT.labak), expected: denied('P0001', 'not_found') },
  { name: 'secret key makes one', as: 'service', rpc: 'create_entry_with_draft',
    args: () => createArgs(TENANT.labak), expected: denied('42501', 'permission denied for function create_entry_with_draft') },
  { name: 'editor settles the checks of another tenant\'s copy', as: 'editor_labak', rpc: 'confirm_copied',
    args: (c) => ({ p_entry_id: c.demoEntry }), expected: { ok: true, value: 0 } },
  { name: 'revoked member saves a draft', as: 'revoked', rpc: 'save_draft',
    args: (c) => draftArgs(c.labakEntry), expected: denied('P0001', 'not_found') },
  // Replaced drafts (20261230111000): a copy is a document, held to its tenant.
  { name: 'editor reads another tenant\'s replaced draft', as: 'editor_labak', rpc: 'replaced_draft_by_id',
    args: (c) => ({ p_id: c.demoCopy }), expected: { ok: true, value: null } },
  { name: 'editor takes another tenant\'s replaced draft back into it', as: 'editor_labak', rpc: 'take_back_draft',
    args: (c) => ({ ...draftArgs(c.demoEntry), p_replaced_id: c.demoCopy, p_preview_detail: null }), expected: denied('P0001', 'not_found') },
  { name: 'editor of demo requests publication of a labak entry', as: 'editor_demo', rpc: 'request_publish',
    args: (c) => ({ p_entry_id: c.labakEntry, p_expected_draft_version: 1 }), expected: denied('P0001', 'not_found') },
  { name: 'editor registers an asset outside its path', as: 'editor_labak', rpc: 'register_asset',
    args: () => {
      const id = randomUUID();
      return { p_asset_id: id, p_tenant_id: TENANT.labak, p_original_path: `${TENANT.labak}/${randomUUID()}/a.jpg`,
        p_filename: 'a.jpg', p_mime: 'image/jpeg', p_bytes: 1, p_width: 1, p_height: 1, p_sha256: 'a'.repeat(64) };
    }, expected: denied('P0001', 'forbidden') },
  { name: 'editor calls a worker function', as: 'editor_labak', rpc: 'worker_claim_requests',
    args: () => ({ p_limit: 1 }), expected: denied('42501', 'permission denied for function worker_claim_requests') },
  { name: 'anon calls an editor function', as: 'anon', rpc: 'create_entry',
    args: () => ({ p_tenant_id: TENANT.labak, p_type: 'news' }), expected: denied('42501', 'permission denied for schema api') }, // anon has no USAGE on api
  { name: 'secret key reads the sites through Vault', as: 'service', rpc: 'worker_sites', setof: true,
    args: () => ({ p_tenant_id: TENANT.demo }),
    shape: (v) => (v as { base_url: string }[]).map((s) => s.base_url).sort(), expected: { ok: true, value: [DEMO_SITE.baseUrl] } },
  { name: 'editor lists entries: own tenant only', as: 'editor_labak', view: 'entry_list', column: 'tenant_id',
    expected: { ok: true, value: [TENANT.labak] } },
  { name: 'platform admin without membership sees no tenants', as: 'platform_admin', view: 'my_tenants', column: 'id',
    expected: { ok: true, value: [] } },
  { name: 'anon reads an editor view', as: 'anon', view: 'entry_list', column: 'tenant_id',
    expected: denied('42501', 'permission denied for schema api') },
];

const restClient = async (as: Caller): Promise<SupabaseClient> =>
  as === 'anon' ? anonClient() : as === 'service' ? secretClient() : editorClient(as);

const distinctSorted = (values: unknown[]) => [...new Set(values)].sort();

async function viaRest(c: Case, ctx: Context): Promise<Outcome> {
  const api = (await restClient(c.as)).schema('api');
  if ('view' in c) {
    const { data, error } = await api.from(c.view).select(c.column);
    if (error) return { ok: false, code: error.code, message: error.message };
    return { ok: true, value: distinctSorted((data as unknown as Record<string, unknown>[]).map((r) => r[c.column])) };
  }
  const { data, error } = await api.rpc(c.rpc, c.args(ctx));
  if (error) return { ok: false, code: error.code, message: error.message };
  return { ok: true, value: c.shape ? c.shape(data) : data };
}

async function viaSql(c: Case, ctx: Context): Promise<Outcome> {
  const db = await pgAs(c.as);
  try {
    if ('view' in c) {
      const { rows } = await db.query(`select "${c.column}" as v from api."${c.view}"`);
      return { ok: true, value: distinctSorted(rows.map((r) => r.v)) };
    }
    const args = Object.entries(c.args(ctx));
    const named = args.map(([k], i) => `${k} => $${i + 1}`).join(', ');
    const values = args.map(([, v]) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v));
    // A set-returning function is read as rows, a scalar one as its value: the
    // same shapes PostgREST returns.
    const { rows } = await db.query(`select to_jsonb(r) as v from api."${c.rpc}"(${named}) r`, values);
    // A scalar function answers exactly one row; anything else is a clear failure, not a TypeError.
    if (!c.setof && rows.length !== 1) throw new Error(`${c.rpc}: expected exactly one row, got ${rows.length}`);
    const value = c.setof ? rows.map((r) => r.v) : unwrap(rows[0].v);
    return { ok: true, value: c.shape ? c.shape(value) : value };
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return { ok: false, code: err.code, message: err.message };
  } finally {
    await closeClient(db); // rolls back
  }
}

// A scalar function called in FROM yields one row with one column named after
// the function, so to_jsonb(r) is {"<function name>": value}; unwrap takes the
// value. (A function returning a composite yields its columns instead, and is
// kept whole.)
const unwrap = (v: Record<string, unknown> | null) => {
  if (v === null) return null; // a jsonb function that answered null
  const values = Object.values(v);
  return values.length === 1 ? values[0] : v;
};

describe('A14: SQL impersonation and PostgREST agree', () => {
  const ctx = {} as Context;
  beforeAll(async () => {
    const labak = await (await editorClient('editor_labak')).schema('api').rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news' });
    const demo = await (await editorClient('editor_demo')).schema('api').rpc('create_entry', { p_tenant_id: TENANT.demo, p_type: 'news' });
    expect(labak.error).toBeNull();
    expect(demo.error).toBeNull();
    ctx.labakEntry = labak.data as string;
    ctx.demoEntry = demo.data as string;
    const [copy] = await ownerQuery<{ id: string }>(
      `insert into cms.replaced_drafts (tenant_id, entry_id, draft_version, schema_version, data, reason, saved_at)
       values ($1, $2, 1, 1, '{"title": "demo"}', 'conflict', now()) returning id`,
      [TENANT.demo, ctx.demoEntry],
    );
    ctx.demoCopy = copy!.id;
  });
  afterAll(closeAll);

  it('has 19 cases', () => {
    expect(PARITY_CASES).toHaveLength(19);
  });

  it.each(PARITY_CASES.map((c) => [c.name, c] as const))('SQL impersonation and REST agree: %s', async (_name, c) => {
    const rest = await viaRest(c, ctx);
    const sql = await viaSql(c, ctx);
    expect(rest).toEqual(c.expected);
    expect(sql).toEqual(rest);
  });
});

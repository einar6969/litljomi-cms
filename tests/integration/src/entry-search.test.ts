// The search in entries' titles and text over real HTTP (NV-04; 20261230102000_draft_text.sql; spec
// §4.5, §4.6), and what it costs on a large tenant. 145_draft_text.test.sql pins the catalog, what is
// text and what is not, and the persona matrix in SQL; here the same questions go through PostgREST
// with each persona's own session. Every text carries a per-run token: the local database keeps
// earlier runs' entries.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonClient, editorClient, secretClient } from './clients.ts';
import { PERSONAS, TENANT, type PersonaName } from './fixtures.ts';
import { closeAll, closeClient, ownerQuery, pgAs } from './sql.ts';

const token = randomBytes(4).toString('hex');
const created: string[] = [];

type Hit = { id: string; title: string | null; in_title: boolean; snippet: string | null };

async function search(as: PersonaName, tenantId: string, query: string, limit = 20): Promise<Hit[]> {
  const { data, error } = await (await editorClient(as)).schema('api').rpc('search_entries', { p_tenant_id: tenantId, p_types: ['news'], p_query: query, p_limit: limit });
  expect(error).toBeNull();
  return data as Hit[];
}

async function entry(as: 'editor_labak' | 'editor_demo', title: string, words: string): Promise<string> {
  const api = (await editorClient(as)).schema('api');
  const { data: id, error } = await api.rpc('create_entry', { p_tenant_id: as === 'editor_labak' ? TENANT.labak : TENANT.demo, p_type: 'news' });
  if (error) throw new Error(error.message);
  const [first, bold, ...rest] = words.split(' ');
  const text = [{ type: 'text', text: `${first} ` }, { type: 'text', text: bold!, marks: [{ type: 'bold' }] }, { type: 'text', text: ` ${rest.join(' ')}` }];
  const saved = await api.rpc('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: { title, body: { type: 'doc', content: [{ type: 'paragraph', content: text }] } }, p_schema_version: 1, p_title: title, p_sort_at: null });
  if (saved.error) throw new Error(saved.error.message);
  created.push(id as string);
  return id as string;
}

let labak: string;
let demo: string;
beforeAll(async () => {
  labak = await entry('editor_labak', 'Jólaopnun', `Leyniuppskrift ömmu ${token} er geymd í skúffunni`);
  demo = await entry('editor_demo', 'Jólaopnun', `Leyniuppskrift ömmu ${token} er geymd annars staðar`);
});
afterAll(async () => {
  await ownerQuery('update cms.entries set archived_at = now() where id = any($1::uuid[]) and archived_at is null', [created]);
  await closeAll();
});

describe('api.search_entries over the Data API', () => {
  it('finds a phrase across bold in the editor\'s own tenant, with its line and nothing more of the text', async () => {
    const hits = await search('editor_labak', TENANT.labak, `leyniuppskrift ÖMMU ${token}`);
    expect(hits).toMatchObject([{ id: labak, title: 'Jólaopnun', in_title: false, snippet: `Leyniuppskrift ömmu ${token} er geymd í skúffunni` }]);
    expect(Object.keys(hits[0]!).sort()).toEqual(['archived_at', 'first_published_at', 'id', 'in_title', 'slug', 'snippet', 'status', 'title', 'type', 'updated_at']);
  });

  it('answers an editor nothing of another tenant, named or not', async () => {
    expect((await search('editor_demo', TENANT.demo, token)).map((h) => h.id)).toEqual([demo]);
    expect(await search('editor_demo', TENANT.labak, token)).toEqual([]);
    expect(await search('editor_labak', TENANT.demo, token)).toEqual([]);
  });

  it.each(['outsider', 'revoked', 'platform_admin'] as const)('answers %s nothing of either tenant', async (persona) => {
    for (const tenant of [TENANT.labak, TENANT.demo]) expect(await search(persona, tenant, token)).toEqual([]);
  });

  it('refuses anon and the secret key', async () => {
    for (const client of [anonClient(), secretClient()]) {
      const { error } = await client.schema('api').rpc('search_entries', { p_tenant_id: TENANT.labak, p_types: ['news'], p_query: token, p_limit: 5 });
      expect(error?.code).toBe('42501');
    }
  });

  it('follows the draft: what was taken out is no longer found', async () => {
    const id = await entry('editor_labak', 'Breytist', `Gamalt orðalag gamalt${token}`);
    expect((await search('editor_labak', TENANT.labak, `gamalt${token}`)).map((h) => h.id)).toEqual([id]);
    const { error } = await (await editorClient('editor_labak')).schema('api').rpc('save_draft', { p_entry_id: id, p_expected_version: 2, p_data: { title: 'Breytist' }, p_schema_version: 1, p_title: 'Breytist', p_sort_at: null });
    expect(error).toBeNull();
    expect(await search('editor_labak', TENANT.labak, `gamalt${token}`)).toEqual([]);
  });
});

describe('a tenant of 3,000 entries', () => {
  it('is searched, sorted and narrowed far below the 3 s limit', async () => {
    const tenant = randomUUID();
    const editor = PERSONAS.editor_labak.id;
    const c = await pgAs('owner');
    try {
      await c.query(`insert into cms.tenants (id, slug, name) values ($1, $2, 'Tímamæling')`, [tenant, `search-${token}`]);
      await c.query('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [tenant, editor]);
      await c.query(`insert into cms.entries (id, tenant_id, type, slug, created_by) select md5($1::text || n)::uuid, $1::uuid, 'news', 'n-' || n, $2 from generate_series(1, 3000) n`, [tenant, editor]);
      // Four in five short, some long and one in twenty very long: about 30 MB of text.
      await c.query(
        `insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
         select md5($1::text || n)::uuid, $1::uuid, 1,
                jsonb_build_object('body', jsonb_build_object('type', 'doc', 'content', (
                  select jsonb_agg(jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
                    jsonb_build_object('type', 'text', 'text', 'Bakaríið opnar klukkan sjö á morgnana og býður upp á nýbakað brauð, snúða og vínarbrauð. ' || md5(n::text || k) || ' '),
                    jsonb_build_object('type', 'text', 'text', 'Félagsmenn fá afslátt', 'marks', '[{"type": "bold"}]'::jsonb),
                    jsonb_build_object('type', 'text', 'text', ' samkvæmt ákvörðun aðalfundar; öllum er velkomið að líta við í hádeginu eða síðdegis, „hvort sem er“. ' || md5(k::text || n)))))
                  from generate_series(1, case when n % 20 = 0 then 300 when n % 20 < 4 then 50 else 5 + n % 11 end) k))),
                'Frétt ' || n, $2
         from generate_series(1, 3000) n`,
        [tenant, editor],
      );
      const asEditor = async () => {
        await c.query(`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: editor, role: 'authenticated', aal: 'aal1' })]);
        await c.query(`set local statement_timeout = '3s'`);
      };
      const timed = async (name: string, text: string, params: unknown[]): Promise<number> => {
        const started = performance.now();
        const { rows } = await c.query(text, params);
        const ms = performance.now() - started;
        console.log(`entry search timing: ${name}: ${ms.toFixed(0)} ms`);
        expect(ms, name).toBeLessThan(1000);
        return rows.length;
      };
      const ask = (name: string, query: string) => timed(name, `select * from api.search_entries($1, array['news'], $2, 9)`, [tenant, query]);

      // Before the statistics know the rows, as in the minute after an import, and after.
      await asEditor();
      expect(await ask('before analyze, no match', 'finnst hvergi')).toBe(0);
      await c.query('reset role');
      await c.query('set local statement_timeout to default');
      await c.query('analyze cms.entries, cms.drafts, cms.draft_text, cms.memberships');
      await asEditor();
      expect(await ask('no match, so every text is read', 'finnst hvergi')).toBe(0);
      expect(await ask('a phrase every entry holds', 'félagsmenn fá afslátt samkvæmt')).toBe(9);
      expect(await ask('one title', 'frétt 2999')).toBe(1);
      const list = `from api.entry_list where tenant_id = $1 and type = 'news' and archived_at is null`;
      expect(await timed('the list by title', `select id, title ${list} order by title_order nulls last, id limit 1000`, [tenant])).toBe(1000);
      expect(await timed('the list by status', `select id, title ${list} order by status_rank desc nulls last, id limit 1000`, [tenant])).toBe(1000);
      expect(await timed('the picker\'s search', `select id ${list} and search_text ilike '%n-29%' and search_text ilike '%frétt%' order by title_order nulls last, id limit 201`, [tenant])).toBe(111);
    } finally {
      await closeClient(c); // rolls everything back
    }
    expect(await ownerQuery('select 1 from cms.tenants where id = $1', [tenant])).toEqual([]);
  });
});

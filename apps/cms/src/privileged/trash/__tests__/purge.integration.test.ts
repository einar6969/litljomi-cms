// H2's permanent deletion against the local stack (docs-1.0:docs/plans/2026-12-03-trash.md sections 3 and
// 5): the real server actions with each editor's real session, the real privileged purge with the
// secret key, on the real database and Storage.
//   - An editor deletes their own tenant's trashed entry and file for good: the rows go, a tombstone
//     and an audit event name the editor as the actor.
//   - Another tenant's id (or one not in the trash) is refused before the secret-key client exists.
//   - A deleted file's original and thumbnail are orphans the sweep's step 4 removes; ages are
//     simulated by backdating storage.objects.created_at as the owner, never by waiting.
// The local database keeps earlier runs' rows, so every title and file carries a per-run token.
import { randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { editorApiClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS, TENANT, type PersonaName } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery, withTx } from '../../../../../../tests/integration/src/sql.ts';
import type { SupabaseClient } from '@/lib/supabase/types';

// Every action call runs with the session set here; shared through globalThis, as the integration
// files run in one process without isolation (conflict.integration.test.ts).
const session = vi.hoisted(() => ((globalThis as { editorSession?: { current: unknown } }).editorSession ??= { current: null }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: async () => session.current }));

const { purgeAssetsAction, purgeEntryAction, trashAssetsAction } = await import('@/app/(editor)/t/[tenant]/trash-actions');
const { registerAssetAction } = await import('@/app/(editor)/t/[tenant]/asset-actions');
const { purgeTrashed } = await import('../purge');
const { createAdminClient } = await import('../../admin-client');
const { removePrivateOrphans, ORPHAN_GRACE_SECONDS } = await import('../../worker/media-orphans');

const token = randomBytes(4).toString('hex');
const clients = new Map<PersonaName, SupabaseClient>();
let jpeg: Uint8Array;

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  for (const persona of ['editor_labak', 'editor_demo'] as const) clients.set(persona, (await editorApiClient(persona)) as unknown as SupabaseClient);
  jpeg = new Uint8Array(await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 90, g: 60, b: 30 } } }).jpeg().toBuffer());
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeAll();
});

const as = <T>(persona: PersonaName, fn: () => Promise<T>): Promise<T> => {
  session.current = clients.get(persona);
  return fn();
};

/** A news entry of labak with a title, moved to the trash by editor_labak. */
async function trashedEntry(title: string): Promise<string> {
  const id = await withTx('editor_labak', async (e) => {
    const created = (await e.query<{ id: string }>(`select api.create_entry($1, 'news') as id`, [TENANT.labak])).rows[0]!.id;
    await e.query(`select api.save_draft($1, 1, $2, 1, $3, null)`, [created, { title }, title]);
    return created;
  });
  await withTx('editor_labak', (e) => e.query('select api.trash_entry($1)', [id]));
  return id;
}

/** A file uploaded and registered in labak's library through the real action, with its thumbnail. */
async function registeredFile(name: string): Promise<{ id: string; path: string; thumb: string }> {
  const id = randomUUID();
  const filename = `${name}-${token}.jpg`;
  const path = `${TENANT.labak}/${id}/${filename}`;
  const { error } = await clients.get('editor_labak')!.storage.from('media-private').upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(`upload: ${error.message}`);
  await expect(as('editor_labak', () => registerAssetAction('labak', id, path, filename))).resolves.toMatchObject({ ok: true, assetId: id });
  const [row] = await ownerQuery<{ thumb_path: string | null }>('select thumb_path from cms.assets where id = $1', [id]);
  if (!row?.thumb_path) throw new Error('no thumbnail');
  return { id, path, thumb: row.thumb_path };
}

const entryExists = async (id: string) => (await ownerQuery('select 1 from cms.entries where id = $1', [id])).length === 1;
const objectExists = async (name: string) => (await ownerQuery(`select 1 from storage.objects where bucket_id = 'media-private' and name = $1`, [name])).length === 1;

describe('„Eyða endanlega" through the privileged purge (H2)', () => {
  it("an editor deletes their own tenant's trashed entry for good; the tombstone and the audit name them", async () => {
    const id = await trashedEntry(`Eyða endanlega ${token}`);

    await expect(as('editor_labak', () => purgeEntryAction('labak', id))).resolves.toEqual({ ok: true, result: 'deleted', uses: [] });

    expect(await entryExists(id)).toBe(false);
    expect(await ownerQuery('select tenant_id, kind, purged_by from cms.purged_items where id = $1', [id])).toEqual([
      { tenant_id: TENANT.labak, kind: 'entry', purged_by: PERSONAS.editor_labak.id },
    ]);
    expect(await ownerQuery(`select action, actor_id, details->>'title' as title from cms.audit_log where target_id = $1 and action = 'entry.deleted'`, [id])).toEqual([
      { action: 'entry.deleted', actor_id: PERSONAS.editor_labak.id, title: `Eyða endanlega ${token}` },
    ]);
  });

  it("another tenant's trashed entry, or one not in the trash, is not_found before the secret-key client exists", async () => {
    const id = await trashedEntry(`Annars ${token}`);
    const admin = vi.fn(createAdminClient);

    // demo's editor, naming labak's tenant or their own: RLS shows them nothing.
    for (const tenantId of [TENANT.labak, TENANT.demo]) {
      await expect(purgeTrashed({ editor: clients.get('editor_demo')!, admin }, 'entry', tenantId, [id])).resolves.toEqual({
        ok: true,
        outcomes: [{ id, result: 'not_found', uses: [] }],
      });
    }
    // labak's own editor, for an entry that is not in the trash.
    const live = await withTx('editor_labak', async (e) => (await e.query<{ id: string }>(`select api.create_entry($1, 'news') as id`, [TENANT.labak])).rows[0]!.id);
    await expect(purgeTrashed({ editor: clients.get('editor_labak')!, admin }, 'entry', TENANT.labak, [live])).resolves.toEqual({
      ok: true,
      outcomes: [{ id: live, result: 'not_found', uses: [] }],
    });
    expect(admin).not.toHaveBeenCalled();

    // Through the action, a tenant the editor is not a member of is not even resolved.
    await expect(as('editor_demo', () => purgeEntryAction('labak', id))).resolves.toEqual({ ok: false, code: 'error' });
    expect(await entryExists(id)).toBe(true);
    expect(await entryExists(live)).toBe(true);
  });

  it("a deleted file's original and thumbnail are removed by the sweep's orphan step", async () => {
    const file = await registeredFile('eyda');
    expect(await objectExists(file.path)).toBe(true);
    expect(await objectExists(file.thumb)).toBe(true);

    // demo's editor cannot move it to the trash or delete it.
    await expect(as('editor_demo', () => trashAssetsAction('labak', [file.id]))).resolves.toEqual({ ok: false, code: 'error' });
    await expect(as('editor_demo', () => trashAssetsAction('demo', [file.id]))).resolves.toEqual({ ok: true, results: [{ id: file.id, result: 'not_found', uses: [] }] });

    await expect(as('editor_labak', () => trashAssetsAction('labak', [file.id]))).resolves.toEqual({ ok: true, results: [{ id: file.id, result: 'trashed', uses: [] }] });
    await expect(as('editor_demo', () => purgeAssetsAction('demo', [file.id]))).resolves.toEqual({ ok: true, results: [{ id: file.id, result: 'not_found', uses: [] }] });
    await expect(as('editor_labak', () => purgeAssetsAction('labak', [file.id]))).resolves.toEqual({ ok: true, results: [{ id: file.id, result: 'deleted', uses: [] }] });

    expect(await ownerQuery('select 1 from cms.assets where id = $1', [file.id])).toEqual([]);
    expect(await ownerQuery('select kind, purged_by from cms.purged_items where id = $1', [file.id])).toEqual([{ kind: 'asset', purged_by: PERSONAS.editor_labak.id }]);
    // Storage is the sweep's: the objects stay until they are older than the grace period.
    expect(await objectExists(file.path)).toBe(true);
    expect(await objectExists(file.thumb)).toBe(true);
    await ownerQuery(`update storage.objects set created_at = now() - make_interval(secs => $2) where bucket_id = 'media-private' and name = any($1)`, [
      [file.path, file.thumb],
      ORPHAN_GRACE_SECONDS + 60,
    ]);

    // Up to Storage's batch limit, so orphans left by earlier test runs cannot crowd ours out.
    const removed = await removePrivateOrphans(createAdminClient(), { limit: 1000 });

    expect(removed).toEqual(expect.arrayContaining([file.path, file.thumb]));
    expect(await objectExists(file.path)).toBe(false);
    expect(await objectExists(file.thumb)).toBe(false);
  });
});

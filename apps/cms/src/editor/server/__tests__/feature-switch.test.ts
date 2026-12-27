// The editor's question to a switch (api.feature_enabled; decision 107, point 10): on only when the
// database answers exactly true, and off for every other answer, an error or a throw included, so
// that an editor sees what is true without the feature.
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';
import { featureEnabled } from '../feature-switch';

const TENANT = '00000000-0000-4000-8000-0000000000f1';

/** A client whose `rpc` answers with `answer`, recording each call. */
function fakeClient(answer: () => Promise<{ data: unknown; error: { code: string } | null }>) {
  const calls: { name: string; args: unknown }[] = [];
  const client = {
    rpc: (name: string, args: unknown) => {
      calls.push({ name, args });
      return answer();
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

describe('featureEnabled', () => {
  it('asks api.feature_enabled once, for the feature and the tenant, and is on when it answers true', async () => {
    const { client, calls } = fakeClient(async () => ({ data: true, error: null }));
    expect(await featureEnabled(client, 'shared_releases', TENANT)).toBe(true);
    expect(calls).toEqual([{ name: 'feature_enabled', args: { p_feature: 'shared_releases', p_tenant_id: TENANT } }]);
  });

  it('is off when the database answers false', async () => {
    const { client } = fakeClient(async () => ({ data: false, error: null }));
    expect(await featureEnabled(client, 'shared_releases', TENANT)).toBe(false);
  });

  it('is off when the function is missing or refuses (an error)', async () => {
    // PGRST202: the function is not in the schema cache, as before the migration.
    for (const code of ['PGRST202', '42501', '57014']) {
      const { client } = fakeClient(async () => ({ data: null, error: { code } }));
      expect(await featureEnabled(client, 'shared_releases', TENANT)).toBe(false);
    }
  });

  it('is off when the call throws (the network)', async () => {
    const { client } = fakeClient(async () => {
      throw new Error('fetch failed');
    });
    expect(await featureEnabled(client, 'shared_releases', TENANT)).toBe(false);
  });

  it('is off for any answer but exactly true', async () => {
    for (const data of [null, 'true', 1, [true], { feature_enabled: true }]) {
      const { client } = fakeClient(async () => ({ data, error: null }));
      expect(await featureEnabled(client, 'shared_releases', TENANT)).toBe(false);
    }
  });
});

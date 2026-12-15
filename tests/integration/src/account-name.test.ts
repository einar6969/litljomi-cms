// The account's name (architecture §4.4, "The account's name") over the local stack's Auth: written
// to user_metadata.full_name by the account itself (an invitation's set-password call, the account
// page's „Nafn“ row) and by Einar's `provision editor-name`. Auth merges what it is sent with the keys
// already there, so a name never takes another key with it; an account with an authenticator writes
// its name from an aal1 session, as editors' sessions are; and the name never reaches the token's
// access claims (role, aal, amr), so nothing reads it for access.
//
// Every test uses its own throwaway user.
import { afterAll, describe, expect, it } from 'vitest';
import { runCli } from '../../../tools/cli/src/cli.ts';
import { adminAuth, auth, brief, claims, deleteThrowawayUsers, newUser, passwordSession, passwordSignIn, totp } from './auth-api.ts';
import { env } from './env.ts';

const metadataOf = async (userId: string) => (await adminAuth(`/admin/users/${userId}`, { method: 'GET' })).json.user_metadata as Record<string, unknown>;

/** A confirmed throwaway user whose metadata already holds keys of its own. */
async function userWith(metadata: Record<string, unknown>) {
  const user = await newUser('name');
  const set = await adminAuth(`/admin/users/${user.id}`, { method: 'PUT', body: { user_metadata: metadata } });
  expect(set.status, brief(set)).toBe(200);
  return user;
}

afterAll(async () => {
  await deleteThrowawayUsers();
});

describe('the account name in Auth', () => {
  it("an invitation's one call sets the password and the name, and the name is not in the token's access claims", async () => {
    const user = await newUser('name-invite', { invite: true });
    const verified = await auth('/verify', { body: { type: 'invite', token_hash: user.inviteTokenHash } });
    expect(verified.status, brief(verified)).toBe(200);
    const before = await metadataOf(user.id);
    const password = `pw-${user.id}`;
    const set = await auth('/user', { method: 'PUT', token: verified.json.access_token, body: { password, data: { full_name: 'Dagný Ósk Jónsdóttir' } } });
    expect(set.status, brief(set)).toBe(200);
    expect(await metadataOf(user.id)).toEqual({ ...before, full_name: 'Dagný Ósk Jónsdóttir' });
    const signedIn = await passwordSignIn(user.email, password);
    expect(signedIn.status, brief(signedIn)).toBe(200);
    const token = claims(signedIn.json.access_token);
    expect(token.role).toBe('authenticated');
    expect(token.user_metadata.full_name).toBe('Dagný Ósk Jónsdóttir');
    expect(token.app_metadata.full_name).toBeUndefined();
  });

  it("the account page's write merges the name with the keys already there", async () => {
    const user = await userWith({ keep: 'x', nested: { a: [1, 2] } });
    const session = await passwordSession(user);
    const set = await auth('/user', { method: 'PUT', token: session.json.access_token, body: { data: { full_name: 'Einar Zoega' } } });
    expect(set.status, brief(set)).toBe(200);
    expect(await metadataOf(user.id)).toMatchObject({ keep: 'x', nested: { a: [1, 2] }, full_name: 'Einar Zoega' });
  });

  it('an account with a verified authenticator writes its name from an aal1 session', async () => {
    const user = await newUser('name-totp');
    const first = await passwordSession(user);
    const enrol = await auth('/factors', { token: first.json.access_token, body: { factor_type: 'totp', friendly_name: 'it' } });
    expect(enrol.status, brief(enrol)).toBe(200);
    const challenge = await auth(`/factors/${enrol.json.id}/challenge`, { token: first.json.access_token, body: {} });
    const verify = await auth(`/factors/${enrol.json.id}/verify`, { token: first.json.access_token, body: { challenge_id: challenge.json.id, code: totp(enrol.json.totp.secret) } });
    expect(verify.status, brief(verify)).toBe(200);
    const later = await passwordSession(user);
    expect(claims(later.json.access_token).aal).toBe('aal1');
    const set = await auth('/user', { method: 'PUT', token: later.json.access_token, body: { data: { full_name: 'Platform Admin' } } });
    expect(set.status, brief(set)).toBe(200);
    expect((await metadataOf(user.id)).full_name).toBe('Platform Admin');
  });

  it('`provision editor-name --local` writes only full_name, normalised, and keeps every other key', async () => {
    const user = await userWith({ keep: 'x', full_name: 'Gamalt' });
    const out: string[] = [];
    const envFile = '/test/.env.local-provision';
    const code = await runCli(['provision', 'editor-name', '--email', user.email.toUpperCase(), '--name', '  Jón-Gunnar   Ólafsson ', '--local', `--env-file=${envFile}`], {
      log: (line) => out.push(line),
      error: (line) => out.push(line),
      provision: {
        fetch: (url, init) => fetch(url, init),
        readTextFile: async (path) => {
          expect(path).toBe(envFile);
          return [`NEXT_PUBLIC_SUPABASE_URL=${env.apiUrl}`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${env.publishableKey}`, `SUPABASE_SECRET_KEY=${env.secretKey}`, ''].join('\n');
        },
        readStdin: async () => null,
      },
    });
    expect(code, out.join('\n')).toBe(0);
    expect(out.at(-1)).toBe(`user ${user.id}: name set to "Jón-Gunnar Ólafsson"`);
    expect(out.join('\n')).not.toContain(env.secretKey);
    const after = await metadataOf(user.id);
    expect(after).toMatchObject({ keep: 'x', full_name: 'Jón-Gunnar Ólafsson' });
  });
});

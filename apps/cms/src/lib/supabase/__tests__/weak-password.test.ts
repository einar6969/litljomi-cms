// Decision 113.8: a longer minimum for new passwords and a check against known leaked ones. Both are
// Auth's to enforce, and the CMS reads two things of the installed auth-js: the `reasons` on its
// error when a new password is refused, and that a sign-in with a password Auth now calls weak is
// no error at all. This runs the installed library against Auth's answers, as GoTrue v2.197.0
// writes them (internal/api/errors.go, token.go and password.go there) to a client that sends
// X-Supabase-Api-Version 2024-01-01, which auth-js does. The check against leaked passwords is a
// setting of the hosted project and can't be tried on the local stack: this is the only test of
// its answer.
import { createClient, isAuthWeakPasswordError } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it } from 'vitest';
import { newPasswordFailure } from '@/account/outcome';
import { setPasswordFailureMessage } from '@/app/auth/password/outcome';
import { signInFailureMessage } from '@/app/login/outcome';
import { t } from '@/i18n/is';

const AUTH = 'http://127.0.0.1:54321/auth/v1';
const EMAIL = 'ritstjori@example.is';
const SHORT = 'Password should be at least 10 characters.';
const PWNED = 'Password is known to be weak and easy to guess, please choose a different one.';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' } });

/** Auth's session for a right password; `weak` is what it says of the password beside it. */
const session = (weak: { message: string; reasons: string[] } | null) =>
  json(200, {
    access_token: 'access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'refresh-token',
    user: { id: '6f0c1f5e-3c0b-4a65-9f0e-0d6a8f3f7c11', aud: 'authenticated', email: EMAIL, app_metadata: {}, user_metadata: {} },
    weak_password: weak,
  });

/** Auth's refusal of a new password (PUT /user): 422, the code, and why. */
const refused = (message: string, reasons: string[]) => json(422, { code: 'weak_password', message, weak_password: { reasons } });

let signIn: Response;
let update: Response;
let asked: string[];

beforeEach(() => {
  asked = [];
  signIn = session(null);
  update = refused(SHORT, ['length']);
});

/** A client as the browser's is for these two calls, over answers this test gives. */
function client() {
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    const method = init?.method ?? 'GET';
    asked.push(`${method} ${url.slice(AUTH.length)}`);
    if (method === 'POST' && url === `${AUTH}/token?grant_type=password`) return signIn;
    if (method === 'PUT' && url.startsWith(`${AUTH}/user`)) return update;
    return json(404, { code: 'not_found', message: `no answer for ${method} ${url}` });
  };
  return createClient('http://127.0.0.1:54321', 'sb_publishable_test_value', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch } });
}

describe('a new password that Auth refuses as weak, through the installed auth-js', () => {
  it.each([
    ['shorter than the minimum', SHORT, ['length'], t.password.tooShort],
    ['among known leaked ones', PWNED, ['pwned'], t.password.leaked],
    ['both', `${SHORT} ${PWNED}`, ['length', 'pwned'], t.password.tooShort],
  ])('%s: the error carries the reasons, and the pages say which', async (_case, message, reasons, said) => {
    update = refused(message, reasons);
    const { auth } = client();
    expect((await auth.signInWithPassword({ email: EMAIL, password: 'current password 1' })).error).toBeNull();
    const { error } = await auth.updateUser({ password: 'x' });
    expect(asked).toEqual(['POST /token?grant_type=password', 'PUT /user']);
    expect(isAuthWeakPasswordError(error)).toBe(true);
    expect(error).toMatchObject({ status: 422, code: 'weak_password', reasons });
    expect(setPasswordFailureMessage(error)).toBe(said);
    expect(newPasswordFailure(error)).toEqual({ field: 'new', message: said });
  });

  it('with no reasons in the answer: the error has none, and the pages say only that it is not secure enough', async () => {
    update = json(422, { code: 'weak_password', message: 'x' });
    const { auth } = client();
    await auth.signInWithPassword({ email: EMAIL, password: 'current password 1' });
    const { error } = await auth.updateUser({ password: 'x' });
    expect(error).toMatchObject({ status: 422, code: 'weak_password', reasons: [] });
    expect(setPasswordFailureMessage(error)).toBe(t.password.weak);
  });
});

// Auth checks the password at sign-in by its present rules too (`ResourceOwnerPasswordGrant`), but
// a right password that fails them still gets its session: Auth says so beside it. So a password
// chosen under the earlier minimum, or one since found among leaked ones, signs in as before; the
// sign-in form reads the error alone and tells the editor nothing.
describe('a sign-in with a password that Auth now calls weak, through the installed auth-js', () => {
  it.each([
    ['shorter than the minimum', { message: SHORT, reasons: ['length'] }],
    ['among known leaked ones', { message: PWNED, reasons: ['pwned'] }],
  ])('%s: no error, a session, and the remark beside it', async (_case, weak) => {
    signIn = session(weak);
    const { data, error } = await client().auth.signInWithPassword({ email: EMAIL, password: 'abc123' });
    expect(error).toBeNull();
    expect(data.session?.access_token).toBe('access-token');
    expect(data.user?.email).toBe(EMAIL);
    expect(data.weakPassword).toEqual(weak);
  });

  // Auth v2.197.0 never answers a sign-in so. If a later one did, there would be no session to sign
  // in with, and the form's one neutral sentence would not say that the password was the right one.
  it('if Auth ever refused such a sign-in outright, the form would say what it says of any failed sign-in', async () => {
    signIn = refused(SHORT, ['length']);
    const { data, error } = await client().auth.signInWithPassword({ email: EMAIL, password: 'abc123' });
    expect(data.session).toBeNull();
    expect(isAuthWeakPasswordError(error)).toBe(true);
    expect(signInFailureMessage(error)).toBe(t.login.failed);
  });
});

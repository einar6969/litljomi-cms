import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT ${to}`);
  }),
}));

const { loadAccount } = await import('../load');

const auth = { getUser: vi.fn(), getSession: vi.fn(), mfa: { getAuthenticatorAssuranceLevel: vi.fn() } };
const client = { auth } as never;

beforeEach(() => {
  vi.clearAllMocks();
  auth.getUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'ritstjori@example.is' } }, error: null });
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'token-1' } } });
  auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null });
});

describe('the account page\'s account', () => {
  it('is the address Auth verifies, without an authenticator when Auth names none for the session\'s token', async () => {
    expect(await loadAccount(client)).toEqual({ email: 'ritstjori@example.is', hasAuthenticator: false });
    expect(auth.mfa.getAuthenticatorAssuranceLevel).toHaveBeenCalledExactlyOnceWith('token-1');
  });

  it('has an authenticator when the account has a verified factor, whatever the session\'s level', async () => {
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({ data: { currentLevel: 'aal1', nextLevel: 'aal2' }, error: null });
    expect((await loadAccount(client)).hasAuthenticator).toBe(true);
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null });
    expect((await loadAccount(client)).hasAuthenticator).toBe(true);
  });

  it('sends a visitor without a session to the sign-in page', async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 401 } });
    await expect(loadAccount(client)).rejects.toThrow('REDIRECT /login');
    expect(auth.mfa.getAuthenticatorAssuranceLevel).not.toHaveBeenCalled();
  });

  it('never reads a failure as "no authenticator"', async () => {
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({ data: null, error: { code: 'unexpected_failure', message: 'secret detail' } });
    await expect(loadAccount(client)).rejects.toThrow('assurance level: unexpected_failure');
  });
});

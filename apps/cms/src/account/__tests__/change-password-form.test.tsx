// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// React's act() warns unless the environment says it is a test.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInWithPassword: vi.fn(),
  updateUser: vi.fn(),
  admin: { signOut: vi.fn() },
  mfa: { listFactors: vi.fn(), challengeAndVerify: vi.fn() },
}));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: vi.fn(() => ({ auth })) }));

const { ChangePasswordForm } = await import('../ChangePasswordForm');
const { PasswordRow } = await import('../PasswordRow');
const { t } = await import('@/i18n/is');

const EMAIL = 'ritstjori@example.is';
const CURRENT = 'gamla lykilorðið 7';
const NEXT = 'nýtt lykilorð 42';
const CODE = '123456';
const FACTOR = { id: 'f-1', factor_type: 'totp', status: 'verified' };
const refusal = (status: number, code: string, more: object = {}) => ({ data: {}, error: { name: 'AuthApiError', status, code, message: `refused ${CURRENT} ${NEXT}`, ...more } });
/** Auth's refusal of a new password as weak, with its reasons as auth-js gives them. */
const weak = (...reasons: string[]) => refusal(422, 'weak_password', { name: 'AuthWeakPasswordError', reasons });

/** The calls to Auth, in order. */
const ran: string[] = [];
let root: Root | undefined;
let errors: ReturnType<typeof vi.spyOn>;
let logs: ReturnType<typeof vi.spyOn>;
let warns: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  ran.length = 0;
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'previous-token' } }, error: null });
  auth.admin.signOut.mockImplementation(async () => (ran.push('end previous'), { data: null, error: null }));
  auth.signInWithPassword.mockImplementation(async () => (ran.push('sign in'), { data: { session: {} }, error: null }));
  auth.mfa.listFactors.mockImplementation(async () => (ran.push('factors'), { data: { all: [FACTOR], totp: [FACTOR], phone: [] }, error: null }));
  auth.mfa.challengeAndVerify.mockImplementation(async () => (ran.push('code'), { data: {}, error: null }));
  auth.updateUser.mockImplementation(async () => (ran.push('update'), { data: { user: {} }, error: null }));
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  logs = vi.spyOn(console, 'log').mockImplementation(() => {});
  warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function render(hasAuthenticator = false): Promise<void> {
  const mounted = createRoot(document.body.appendChild(document.createElement('div')));
  root = mounted;
  await act(async () => mounted.render(<ChangePasswordForm email={EMAIL} hasAuthenticator={hasAuthenticator} />));
}

const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const current = () => input('current-password');
const next = () => input('new-password');
const code = () => input('account-code');
const button = () => document.querySelector('button[type="submit"]') as HTMLButtonElement;
const errorUnder = (id: string) => document.getElementById(`${id}-error`)?.textContent ?? null;
const formAlert = () => document.querySelector('form > [role="alert"]')?.textContent ?? null;
const status = () => document.querySelector('form [role="status"]')?.textContent ?? '';

/** Fills in the form and submits, then waits until the attempt has run its course. */
async function submit(values: { current?: string; next?: string; code?: string } = {}): Promise<void> {
  current().value = values.current ?? CURRENT;
  next().value = values.next ?? NEXT;
  if (code()) code().value = values.code ?? CODE;
  await act(async () => {
    button().form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await vi.waitFor(() => expect(button().disabled).toBe(false));
}

describe('<ChangePasswordForm />', () => {
  it('asks for the current and the new password as a password manager expects', async () => {
    await render();
    expect(current().type).toBe('password');
    expect(current().autocomplete).toBe('current-password');
    expect(current().required).toBe(true);
    expect(next().type).toBe('password');
    expect(next().autocomplete).toBe('new-password');
    expect(next().required).toBe(true);
    // No rule of its own: Auth's minimum is said in the help and enforced by Auth.
    expect(next().minLength).toBe(-1);
    expect(document.getElementById('new-password-help')?.textContent).toBe(t.password.help);
    const username = document.querySelector('input[autocomplete="username"]') as HTMLInputElement;
    expect(username.value).toBe(EMAIL);
    expect(username.hidden).toBe(true);
    expect(button().textContent).toBe(t.password.submit);
    expect((button().form as HTMLFormElement).method).toBe('post');
    expect(code()).toBeNull();
  });

  it('signs in with the current password, then sets the new one, both from the browser', async () => {
    await render();
    await submit();
    expect(ran).toEqual(['sign in', 'end previous', 'update']);
    expect(auth.signInWithPassword).toHaveBeenCalledExactlyOnceWith({ email: EMAIL, password: CURRENT });
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: NEXT });
  });

  // The sign-in makes a new session, which the browser then holds: the one it held before is ended
  // by its own token, so a refused code or new password leaves no session behind.
  it('ends the session the browser held before the sign-in, for that session only, also when the new password is then refused', async () => {
    auth.updateUser.mockResolvedValue(refusal(422, 'weak_password'));
    await render();
    await submit({ next: 'abc' });
    expect(ran).toEqual(['sign in', 'end previous']);
    expect(auth.admin.signOut).toHaveBeenCalledExactlyOnceWith('previous-token', 'local');
  });

  it('ends no session when the current password is refused, and goes on when ending the previous one fails', async () => {
    auth.signInWithPassword.mockResolvedValueOnce(refusal(400, 'invalid_credentials'));
    await render();
    await submit();
    expect(auth.admin.signOut).not.toHaveBeenCalled();

    auth.admin.signOut.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await submit();
    expect(status()).toBe(t.account.changed);
  });

  it('says the password was changed and empties the fields', async () => {
    await render();
    await submit();
    expect(status()).toBe(t.account.changed);
    expect(current().value).toBe('');
    expect(next().value).toBe('');
    expect(formAlert()).toBeNull();
    expect(errorUnder('current-password')).toBeNull();
  });

  it('with a wrong current password: says so under that field, sets nothing, keeps the new password', async () => {
    auth.signInWithPassword.mockResolvedValue(refusal(400, 'invalid_credentials'));
    await render();
    await submit();
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(errorUnder('current-password')).toBe(t.account.wrongCurrent);
    expect(current().getAttribute('aria-invalid')).toBe('true');
    expect(current().getAttribute('aria-describedby')).toBe('current-password-error');
    expect(current().value).toBe('');
    expect(document.activeElement).toBe(current());
    expect(next().value).toBe(NEXT);
    expect(status()).toBe('');
  });

  it('with a too-short new password: says so under that field and keeps the current password', async () => {
    auth.updateUser.mockResolvedValue(weak('length'));
    await render();
    await submit({ next: 'abc' });
    expect(errorUnder('new-password')).toBe(t.password.tooShort);
    expect(next().getAttribute('aria-invalid')).toBe('true');
    expect(next().getAttribute('aria-describedby')).toBe('new-password-help new-password-error');
    expect(next().value).toBe('');
    expect(document.activeElement).toBe(next());
    expect(current().value).toBe(CURRENT);
    expect(status()).toBe('');
  });

  // Decision 113.8: Auth's check against known leaked passwords, and a refusal with no reason given.
  it.each([
    ['a password found among known leaked ones', weak('pwned'), t.password.leaked],
    ['a weak password with no reason given', refusal(422, 'weak_password'), t.password.weak],
  ])('with %s: says so under the new password and keeps the current one', async (_case, answer, message) => {
    auth.updateUser.mockResolvedValue(answer);
    await render();
    await submit();
    expect(errorUnder('new-password')).toBe(message);
    expect(next().getAttribute('aria-invalid')).toBe('true');
    expect(next().value).toBe('');
    expect(document.activeElement).toBe(next());
    expect(current().value).toBe(CURRENT);
    expect(formAlert()).toBeNull();
    expect(status()).toBe('');
  });

  // Auth checks the password at sign-in too once its rules are stricter than when the password was
  // chosen, and then only says so beside the session (`weakPassword`): the current password still
  // proves itself, and the form goes on to set the new one.
  it('accepts a current password that Auth now calls weak, and sets the new one', async () => {
    auth.signInWithPassword.mockImplementation(
      async () => (ran.push('sign in'), { data: { session: {}, user: {}, weakPassword: { reasons: ['length', 'pwned'], message: 'x' } }, error: null }),
    );
    await render();
    await submit({ current: 'abc123' });
    expect(ran).toEqual(['sign in', 'end previous', 'update']);
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: NEXT });
    expect(status()).toBe(t.account.changed);
    expect(errorUnder('current-password')).toBeNull();
    expect(formAlert()).toBeNull();
  });

  it('with the same password again: says to choose another', async () => {
    auth.updateUser.mockResolvedValue(refusal(422, 'same_password'));
    await render();
    await submit({ next: CURRENT });
    expect(errorUnder('new-password')).toBe(t.password.same);
  });

  it("says Auth's rate limit and a failure for the whole form", async () => {
    auth.signInWithPassword.mockResolvedValueOnce(refusal(429, 'over_request_rate_limit'));
    await render();
    await submit();
    expect(formAlert()).toBe(t.login.rateLimited);
    expect(errorUnder('current-password')).toBeNull();

    auth.signInWithPassword.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await submit();
    expect(formAlert()).toBe(t.password.failed);

    auth.updateUser.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await submit();
    expect(formAlert()).toBe(t.password.failed);
    expect(auth.updateUser).toHaveBeenCalledOnce();
  });

  it('clears the last attempt\'s messages when the next one starts, and a success after a failure', async () => {
    auth.signInWithPassword.mockResolvedValueOnce(refusal(400, 'invalid_credentials'));
    await render();
    await submit();
    expect(errorUnder('current-password')).toBe(t.account.wrongCurrent);
    await submit();
    expect(errorUnder('current-password')).toBeNull();
    expect(current().hasAttribute('aria-invalid')).toBe(false);
    expect(status()).toBe(t.account.changed);
  });

  it('runs one attempt at a time', async () => {
    let answer: (value: unknown) => void = () => {};
    auth.signInWithPassword.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await render();
    current().value = CURRENT;
    next().value = NEXT;
    const form = button().form!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(button().disabled).toBe(true);
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(auth.signInWithPassword).toHaveBeenCalledOnce();
    await act(async () => answer({ data: { session: {} }, error: null }));
    await vi.waitFor(() => expect(button().disabled).toBe(false));
  });

  it('never logs the passwords or the code', async () => {
    auth.updateUser.mockResolvedValue(refusal(422, 'weak_password'));
    await render(true);
    await submit();
    const said = JSON.stringify([errors.mock.calls, logs.mock.calls, warns.mock.calls]);
    for (const secret of [CURRENT, NEXT, CODE]) expect(said).not.toContain(secret);
  });

  describe('for an account with an authenticator', () => {
    it('asks for the six-digit code too, as a one-time code', async () => {
      await render(true);
      expect(code().autocomplete).toBe('one-time-code');
      expect(code().inputMode).toBe('numeric');
      expect(code().required).toBe(true);
      expect(code().maxLength).toBe(6);
      expect(document.getElementById('account-code-help')?.textContent).toBe(t.account.codeHelp);
    });

    it('signs in, verifies the code with the account\'s own factor, then sets the password', async () => {
      await render(true);
      await submit();
      expect(ran).toEqual(['sign in', 'end previous', 'factors', 'code', 'update']);
      expect(auth.mfa.challengeAndVerify).toHaveBeenCalledExactlyOnceWith({ factorId: FACTOR.id, code: CODE });
      expect(status()).toBe(t.account.changed);
      expect(code().value).toBe('');
    });

    it('refuses a code that is not six digits before it signs in', async () => {
      await render(true);
      await submit({ code: '12 456' });
      expect(ran).toEqual([]);
      expect(errorUnder('account-code')).toBe(t.password.codeRefused);
      expect(document.activeElement).toBe(code());
    });

    it('with a refused code: says so under the code, sets nothing, keeps both passwords', async () => {
      auth.mfa.challengeAndVerify.mockResolvedValue(refusal(422, 'mfa_verification_failed'));
      await render(true);
      await submit();
      expect(auth.updateUser).not.toHaveBeenCalled();
      expect(errorUnder('account-code')).toBe(t.password.codeRefused);
      expect(code().value).toBe('');
      expect(current().value).toBe(CURRENT);
      expect(next().value).toBe(NEXT);
    });
  });
});

describe('<PasswordRow /> (the account page, Phase C)', () => {
  const byText = (text: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === text) as HTMLButtonElement | undefined;
  const rowStatus = () => document.querySelector('.acct-status')?.textContent ?? '';

  async function renderRow(hasAuthenticator = false): Promise<void> {
    const mounted = createRoot(document.body.appendChild(document.createElement('div')));
    root = mounted;
    await act(async () => mounted.render(<PasswordRow email={EMAIL} hasAuthenticator={hasAuthenticator} />));
  }

  it('opens the form in place with the focus in its first field, and „Hætta við“ closes it', async () => {
    await renderRow();
    expect(current()).toBeNull();
    await act(async () => byText(t.account.changePassword)!.click());
    expect(current()).not.toBeNull();
    expect(document.activeElement).toBe(current());
    // What a change does to other devices is said with the form, and read with it; not at rest.
    expect(document.getElementById(current().closest('[role="group"]')!.getAttribute('aria-describedby')!)!.textContent).toBe(t.account.passwordHelp);
    await act(async () => byText(t.trash.cancel)!.click());
    expect(current()).toBeNull();
    expect(document.body.textContent).not.toContain(t.account.passwordHelp);
    expect(document.activeElement).toBe(byText(t.account.changePassword));
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('closes after a change and says so in the row, with the focus back on its button', async () => {
    await renderRow();
    await act(async () => byText(t.account.changePassword)!.click());
    current().value = CURRENT;
    next().value = NEXT;
    await act(async () => {
      current().form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(current()).toBeNull());
    expect(ran).toEqual(['sign in', 'end previous', 'update']);
    expect(rowStatus()).toBe(t.account.changed);
    expect(document.activeElement).toBe(byText(t.account.changePassword));
    // Opening it again takes the message away.
    await act(async () => byText(t.account.changePassword)!.click());
    expect(rowStatus()).toBe('');
  });

  it('keeps the form open, with its message, when the change is refused', async () => {
    auth.signInWithPassword.mockImplementation(async () => (ran.push('sign in'), refusal(400, 'invalid_credentials')));
    await renderRow();
    await act(async () => byText(t.account.changePassword)!.click());
    current().value = CURRENT;
    next().value = NEXT;
    await act(async () => {
      current().form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(errorUnder('current-password')).toBe(t.account.wrongCurrent));
    expect(current()).not.toBeNull();
    expect(rowStatus()).toBe('');
  });

  it('asks for the code of an account with an authenticator', async () => {
    await renderRow(true);
    await act(async () => byText(t.account.changePassword)!.click());
    expect(code()).not.toBeNull();
  });
});

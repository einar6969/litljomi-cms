// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// React's act() warns unless the environment says it is a test.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const auth = vi.hoisted(() => ({ resetPasswordForEmail: vi.fn(), signInWithPassword: vi.fn(), signOut: vi.fn(), updateUser: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: vi.fn(() => ({ auth })) }));

const { PasswordRow } = await import('../PasswordRow');
const { t } = await import('@/i18n/is');

const EMAIL = 'rit-stjori@example.is';
const TEXT = `Fáðu hlekk sendan á ${EMAIL} til að velja nýtt lykilorð.`;

let root: Root | undefined;
let said: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  vi.clearAllMocks();
  auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
  said = (['error', 'warn', 'log'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const button = (text: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === text) as HTMLButtonElement;
const press = (text: string) => act(async () => button(text).click());
const panel = () => document.querySelector('.acct-form[role="group"]') as HTMLElement | null;
const named = (attribute: string) => document.getElementById(panel()!.getAttribute(attribute)!)!.textContent;
const currentPassword = () => document.getElementById('current-password') as HTMLInputElement | null;

/** Opens the password row's form and presses its „Gleymt lykilorð?“. */
async function open(): Promise<void> {
  const mounted = createRoot(document.body.appendChild(document.createElement('div')));
  root = mounted;
  await act(async () => mounted.render(<PasswordRow email={EMAIL} hasAuthenticator={false} />));
  await press(t.account.changePassword);
  await press(t.login.forgotLink);
}

describe('„Gleymt lykilorð?“ on the account page', () => {
  it('asks first, in the form\'s place, naming the account\'s address, and sends nothing yet', async () => {
    await open();
    expect(currentPassword()).toBeNull();
    expect(named('aria-labelledby')).toBe(t.account.resetTitle);
    expect(named('aria-describedby')).toBe(TEXT);
    expect(document.activeElement).toBe(panel());
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('„Hætta við“ goes back to an empty form, with the focus on „Gleymt lykilorð?“', async () => {
    await open();
    await press(t.trash.cancel);
    expect(panel()).toBeNull();
    expect(currentPassword()!.value).toBe('');
    expect(document.activeElement).toBe(button(t.login.forgotLink));
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('sends the sign-in page\'s own request for the account\'s address, and touches no session', async () => {
    await open();
    await press(t.account.resetSend);
    expect(auth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith(EMAIL, { redirectTo: `${window.location.origin}/auth/confirm` });
    for (const call of [auth.signInWithPassword, auth.signOut, auth.updateUser]) expect(call).not.toHaveBeenCalled();
  });

  it('asks only once while the request runs, says so on the button and keeps the focus there', async () => {
    let finish = (_: unknown) => {};
    auth.resetPasswordForEmail.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await open();
    button(t.account.resetSend).focus();
    await press(t.account.resetSend);
    const sending = button(t.account.resetSending);
    expect(sending.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(sending);
    expect(button(t.trash.cancel).disabled).toBe(true);
    await press(t.account.resetSending);
    expect(auth.resetPasswordForEmail).toHaveBeenCalledOnce();
    await act(async () => finish({ data: {}, error: null }));
    expect(named('aria-labelledby')).toBe(t.account.resetAskedTitle);
  });

  const refusal = (status: number, code: string) => () => auth.resetPasswordForEmail.mockResolvedValue({ data: null, error: { name: 'AuthApiError', status, code, message: EMAIL } });
  it.each([
    ['Auth accepts it', () => undefined],
    ['Auth refuses it', refusal(400, 'validation_failed')],
    ['Auth rate-limits it', refusal(429, 'over_email_send_rate_limit')],
    ['the call throws', () => auth.resetPasswordForEmail.mockRejectedValue(new TypeError('Failed to fetch'))],
  ])('says the same, with the focus on it, and logs nothing, when %s', async (_case, arrange) => {
    arrange();
    await open();
    await press(t.account.resetSend);
    expect(named('aria-labelledby')).toBe(t.account.resetAskedTitle);
    expect(named('aria-describedby')).toBe(t.account.resetAsked);
    expect(document.activeElement).toBe(panel());
    expect(said.flatMap((spy) => spy.mock.calls)).toEqual([]);
  });

  it('„Til baka“ closes the row, with the focus on „Breyta lykilorði“', async () => {
    await open();
    await press(t.account.resetSend);
    await press(t.account.resetBack);
    expect(panel()).toBeNull();
    expect(currentPassword()).toBeNull();
    expect(document.activeElement).toBe(button(t.account.changePassword));
  });
});

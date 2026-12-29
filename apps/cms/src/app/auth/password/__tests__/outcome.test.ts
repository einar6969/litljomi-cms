import { describe, expect, it } from 'vitest';
import { PASSWORD_MIN_LENGTH, t } from '@/i18n/is';
import { codeFailureMessage, setPasswordFailureMessage } from '../outcome';

// Auth's answers to PUT /user { password } on the local stack (GoTrue v2.197.0; tests/integration
// auth-confirm.test.ts, PW-03), in supabase-js's error shape.
const error = (status: number, code: string, message = 'x') => ({ name: 'AuthApiError', status, code, message });
/**
 * A refused new password, as auth-js makes it from Auth's `weak_password.reasons`
 * (`AuthWeakPasswordError`; the installed library's own is read in lib/supabase/__tests__/weak-password.test.ts).
 */
const weak = (reasons: unknown, message = 'x') => ({ name: 'AuthWeakPasswordError', status: 422, code: 'weak_password', message, reasons });

describe('setPasswordFailureMessage (PW-03)', () => {
  it.each([
    ['a password shorter than the minimum', weak(['length']), t.password.tooShort],
    ['a password found among known leaked ones', weak(['pwned']), t.password.leaked],
    ['the password the account has now', error(422, 'same_password'), t.password.same],
    ['a link session more than a day old (secure_password_change)', error(400, 'reauthentication_needed'), t.password.stale],
    ['Auth\'s rate limit', error(429, 'over_request_rate_limit'), t.login.rateLimited],
    ['a 429 without a code', { status: 429 }, t.login.rateLimited],
    ['a session Auth no longer knows', error(403, 'session_not_found'), t.password.failed],
    ['an Auth error', error(500, 'unexpected_failure'), t.password.failed],
    ['a network failure', new TypeError('Failed to fetch'), t.password.failed],
    ['nothing useful', undefined, t.password.failed],
  ])('%s: %j', (_case, failure, message) => {
    expect(setPasswordFailureMessage(failure)).toBe(message);
  });

  it('reads the code and the reasons, not the text, of what Auth says', () => {
    expect(setPasswordFailureMessage(weak(['length'], 'Password is known to be weak and easy to guess, please choose a different one.'))).toBe(t.password.tooShort);
    expect(setPasswordFailureMessage(weak(['pwned'], 'Password should be at least 10 characters.'))).toBe(t.password.leaked);
    expect(setPasswordFailureMessage(error(422, 'weak_password', 'Password should be at least 10 characters.'))).toBe(t.password.weak);
    expect(setPasswordFailureMessage({ status: 422, message: 'weak_password', reasons: ['length'] })).toBe(t.password.failed);
  });
});

// Decision 113.8: a longer minimum for new passwords and a check against known leaked ones. Auth
// refuses both as `weak_password` and says which in `reasons` (`length`, `characters`, `pwned`),
// several at once when several apply.
describe('a refused new password, by Auth\'s reasons (decision 113.8)', () => {
  it('says the minimum for a short password, also when it is a leaked one too: a longer one answers both', () => {
    expect(setPasswordFailureMessage(weak(['length', 'pwned']))).toBe(t.password.tooShort);
    expect(setPasswordFailureMessage(weak(['pwned', 'length']))).toBe(t.password.tooShort);
  });

  it.each([
    ['no reasons', weak([])],
    ['reasons left out', error(422, 'weak_password')],
    ['reasons that are no list', weak('length')],
    ['reasons that are no text', weak([{ length: true }, 7, null])],
    ['a character rule, which this project has none of', weak(['characters'])],
    ['a reason this code does not know', weak(['something_new'])],
  ])('says only that it is not secure enough when Auth gives %s', (_case, failure) => {
    expect(setPasswordFailureMessage(failure)).toBe(t.password.weak);
  });

  it('says a leaked password beside a reason it has no sentence for', () => {
    expect(setPasswordFailureMessage(weak(['characters', 'pwned']))).toBe(t.password.leaked);
  });

  it('names one minimum, in the hint and in the refusal', () => {
    expect(t.password.help).toContain(` ${PASSWORD_MIN_LENGTH} `);
    expect(t.password.tooShort).toContain(` ${PASSWORD_MIN_LENGTH} `);
    expect(t.password.leaked).not.toMatch(/[0-9]/);
    expect(t.password.weak).not.toMatch(/[0-9]/);
  });
});

// Auth's answers to the TOTP challenge and verify (POST /factors/{id}/challenge, /verify), in
// supabase-js's error shape. As the console's code step: one sentence for every refusal (a wrong or
// expired code included), Auth's text never shown; only its rate limit is said apart.
describe('codeFailureMessage (PW-03)', () => {
  it.each([
    ['a wrong or expired code', error(422, 'mfa_verification_failed'), t.password.codeRefused],
    ['a factor Auth does not know', error(404, 'mfa_factor_not_found'), t.password.codeRefused],
    ['Auth\'s rate limit', error(429, 'over_request_rate_limit'), t.login.rateLimited],
    ['a 429 without a code', { status: 429 }, t.login.rateLimited],
    ['an Auth error', error(500, 'unexpected_failure'), t.password.codeRefused],
    ['a network failure', new TypeError('Failed to fetch'), t.password.codeRefused],
    ['nothing useful', undefined, t.password.codeRefused],
  ])('%s: %j', (_case, failure, message) => {
    expect(codeFailureMessage(failure)).toBe(message);
  });
});

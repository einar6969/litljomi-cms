import { t } from '@/i18n/is';

/**
 * The message a refused or failed password update shows on the set-password page (PW-03). Auth's
 * rules for a new password are the only ones (spec §4.4; decision 113.8), so its refusals are said
 * plainly: a weak password by its reason (below), the same as the account's current password, a link
 * session more than a day old (`secure_password_change` then wants a reauthentication the page does
 * not offer), or its rate limit. Anything else, network errors included, gets one message. Only the
 * status, the code and a weak password's reasons are read of `failure`, never its text.
 */
export function setPasswordFailureMessage(failure: unknown): string {
  const { status, code } = statusAndCode(failure);
  if (code === 'weak_password') return weakPasswordMessage(failure);
  if (code === 'same_password') return t.password.same;
  if (code === 'reauthentication_needed') return t.password.stale;
  if (isRateLimit(status, code)) return t.login.rateLimited;
  return t.password.failed;
}

/**
 * The message a refused or failed TOTP code shows on the set-password page, for an account with a
 * verified factor (PW-03). As the console's code step: one sentence for every refusal, a wrong or
 * expired code and a failure alike; only Auth's rate limit is said apart. Only the status and code
 * of `failure` are read, never its text.
 */
export function codeFailureMessage(failure: unknown): string {
  const { status, code } = statusAndCode(failure);
  return isRateLimit(status, code) ? t.login.rateLimited : t.password.codeRefused;
}

/**
 * Why Auth refused a new password as weak. Its answer carries `weak_password.reasons`, which
 * auth-js puts on the error as `reasons` (`AuthWeakPasswordError`): `length` for one under the
 * minimum, `pwned` for one found among known leaked passwords (a hosted setting), and `characters`
 * for a character rule, which this project has none of. Several can come at once. A short password
 * is told the minimum, whatever else is said of it, since a longer one answers both; a leaked one is
 * told so; and with no reason this page has a sentence for, only that it is not secure enough.
 */
function weakPasswordMessage(failure: unknown): string {
  const reasons: unknown = (failure as { reasons?: unknown }).reasons;
  const given = Array.isArray(reasons) ? (reasons as unknown[]) : [];
  if (given.includes('length')) return t.password.tooShort;
  if (given.includes('pwned')) return t.password.leaked;
  return t.password.weak;
}

function statusAndCode(failure: unknown): { status?: unknown; code?: unknown } {
  return typeof failure === 'object' && failure !== null ? (failure as { status?: unknown; code?: unknown }) : {};
}

const isRateLimit = (status: unknown, code: unknown) => status === 429 || code === 'over_request_rate_limit';

import { setPasswordFailureMessage } from '@/app/auth/password/outcome';
import { t } from '@/i18n/is';

/** Where a refusal is said: under one of the form's fields, or for the whole form (`null`). */
export type ChangePasswordFailure = { field: 'current' | 'new' | 'code' | null; message: string };

/**
 * What a refused or failed sign-in with the current password says on the account page. The editor
 * is signed in and the address is their own, so a refused password is said plainly, under its
 * field; Auth's rate limit and everything else (a network error included) are said for the whole
 * form. Only the status and code of `failure` are read, never its text.
 */
export function currentPasswordFailure(failure: unknown): ChangePasswordFailure {
  const { status, code } = statusAndCode(failure);
  if (status === 429 || code === 'over_request_rate_limit') return { field: null, message: t.login.rateLimited };
  if (code === 'invalid_credentials') return { field: 'current', message: t.account.wrongCurrent };
  return { field: null, message: t.password.failed };
}

/**
 * What a refused or failed password update says on the account page: the set-password page's own
 * messages (app/auth/password/outcome.ts), with what Auth refuses of the new password itself (a weak
 * one, whatever the reason, or the one the account has now) said under its field. Auth's
 * reauthentication refusal cannot follow the sign-in the form has just made; if it
 * ever does, it is a plain failure here, never the set-password page's sentence about a link.
 */
export function newPasswordFailure(failure: unknown): ChangePasswordFailure {
  const { code } = statusAndCode(failure);
  if (code === 'reauthentication_needed') return { field: null, message: t.password.failed };
  const message = setPasswordFailureMessage(failure);
  return { field: code === 'weak_password' || code === 'same_password' ? 'new' : null, message };
}

function statusAndCode(failure: unknown): { status?: unknown; code?: unknown } {
  return typeof failure === 'object' && failure !== null ? (failure as { status?: unknown; code?: unknown }) : {};
}

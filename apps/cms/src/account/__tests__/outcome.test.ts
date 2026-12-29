import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { currentPasswordFailure, newPasswordFailure } from '../outcome';

describe('what a refused password change says, and where', () => {
  it('says a refused sign-in with the current password under that field', () => {
    expect(currentPasswordFailure({ status: 400, code: 'invalid_credentials' })).toEqual({ field: 'current', message: t.account.wrongCurrent });
  });

  it("says Auth's rate limit, and any other failure, for the whole form", () => {
    expect(currentPasswordFailure({ status: 429, code: 'over_request_rate_limit' })).toEqual({ field: null, message: t.login.rateLimited });
    expect(currentPasswordFailure(new TypeError('Failed to fetch'))).toEqual({ field: null, message: t.password.failed });
    expect(currentPasswordFailure({ status: 500, code: 'unexpected_failure' })).toEqual({ field: null, message: t.password.failed });
  });

  it("says Auth's refusals of the new password under that field, in the set-password page's words", () => {
    expect(newPasswordFailure({ status: 422, code: 'weak_password', reasons: ['length'] })).toEqual({ field: 'new', message: t.password.tooShort });
    expect(newPasswordFailure({ status: 422, code: 'weak_password', reasons: ['pwned'] })).toEqual({ field: 'new', message: t.password.leaked });
    expect(newPasswordFailure({ status: 422, code: 'weak_password' })).toEqual({ field: 'new', message: t.password.weak });
    expect(newPasswordFailure({ status: 422, code: 'same_password' })).toEqual({ field: 'new', message: t.password.same });
  });

  it('says the rate limit and every other failure for the whole form, never the reset link wording', () => {
    expect(newPasswordFailure({ status: 429 })).toEqual({ field: null, message: t.login.rateLimited });
    // The form has just signed in, so Auth does not ask for a reauthentication; if it ever does,
    // the set-password page's sentence about a link would be wrong here.
    expect(newPasswordFailure({ status: 400, code: 'reauthentication_needed' })).toEqual({ field: null, message: t.password.failed });
    expect(newPasswordFailure({ status: 401, code: 'insufficient_aal' })).toEqual({ field: null, message: t.password.failed });
    expect(newPasswordFailure(undefined)).toEqual({ field: null, message: t.password.failed });
  });
});

import { createBrowserEditorClient } from '@/lib/supabase/browser';

/**
 * Asks Auth for the password-reset email to `email` (spec §4.4; PW-03), for "Gleymt lykilorð?" on
 * the sign-in page and on the account page. Asked from the browser, with the publishable key, as
 * sign-in is (decision 72.4), so Auth's limits count the editor's own address. The email's link
 * lands on the confirm page (`redirectTo`; the template builds it from the Site URL). It ends no
 * session and changes nothing by itself: only the link's own page does.
 *
 * It answers nothing, whatever Auth answers: an unknown address, a refusal, a rate limit and no
 * answer at all are alike, so no caller can show whether an account exists or a mail was sent. The
 * address is not logged or stored.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  try {
    await createBrowserEditorClient().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/confirm` });
  } catch {
    // Like any other answer (see above).
  }
}

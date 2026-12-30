// An account Litljómi controls (its own staff's, the agents'), as an operator has marked it (decision
// 94): the key `litljomi_account` in Supabase Auth's `app_metadata`, which only the secret key can
// write, never the account itself. It is for display alone: such an account is left out of the list
// of editors a client sees, and is named „Litljómi“ in an entry's history (decision 95), and is never said to
// have an entry open (decision 117.1: the database stores no such row for a session with the mark). Nothing
// may read it for access. It lives here because the CMS app (read)
// and the CLI's `provision litljomi-account` (write) share this package.

/** The key in Auth's `app_metadata`. */
export const OPERATOR_ACCOUNT_KEY = 'litljomi_account';

/** Whether an operator has marked the account: exactly `true`, so anything else counts as a client's. */
export function isOperatorAccount(appMetadata: unknown): boolean {
  return typeof appMetadata === 'object' && appMetadata !== null && (appMetadata as Record<string, unknown>)[OPERATOR_ACCOUNT_KEY] === true;
}

// An account's name: presentation only. It is kept in Supabase Auth's `user_metadata.full_name`,
// which the account itself can write, so nothing may read it for access. One rule for everyone
// who writes or reads it: the editor's account page and invitation (write), the editor's pages
// (read), and the CLI's `provision editor-name` (write). It lives here because the CMS app and the
// CLI share this package.

/** The key in Auth's `user_metadata` that holds the account's full name. */
export const ACCOUNT_NAME_KEY = 'full_name';

/** The longest name kept, in characters after normalising. */
export const ACCOUNT_NAME_MAX = 80;

// Control characters, and the bidirectional controls that could make a name read otherwise than it is.
const CONTROLS = /[\p{Cc}‎‏‪-‮⁦-⁩]/gu;

/**
 * The name as it is kept and shown: Unicode NFC, control and bidirectional characters removed, runs
 * of whitespace made one space, trimmed. Null when that leaves no letter or more than
 * `ACCOUNT_NAME_MAX` characters, and for anything that is not a string. Letters and case are kept as
 * typed: „Dagný Ósk Jónsdóttir“ stays as it is.
 */
export function normalizeAccountName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(CONTROLS, ' ').replace(/\s+/gu, ' ').trim();
  if (!/\p{L}/u.test(name)) return null;
  return Array.from(name).length > ACCOUNT_NAME_MAX ? null : name;
}

/** The account's name from Auth's `user_metadata`, normalised; null when there is none or it is not one this rule keeps. */
export function accountNameOf(userMetadata: unknown): string | null {
  if (typeof userMetadata !== 'object' || userMetadata === null) return null;
  return normalizeAccountName((userMetadata as Record<string, unknown>)[ACCOUNT_NAME_KEY]);
}

/**
 * The given name a greeting uses: the first word of a normalised full name. A hyphenated name is one
 * word („Jón-Gunnar Ólafsson“ is greeted „Jón-Gunnar“); of two given names, only the first is used.
 */
export function givenNameOf(fullName: string): string {
  return fullName.split(' ')[0] ?? fullName;
}

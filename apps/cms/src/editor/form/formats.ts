// WR-06: what a text field holds, where its module says so (`text({ format })`). These tell an
// obvious slip from a plausible value, and no more: a value that fails gets a notice, never a
// refusal, so each errs on the side of saying nothing.

/**
 * Something before one @, and after it a domain with a dot and an ending of two letters or more; no
 * spaces. Surrounding spaces are not looked at.
 */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/.test(value.trim());
}

/**
 * A phone number as people write them: digits with spaces, hyphens or dashes, dots and brackets
 * between them, and one + at the front at most, which may stand inside the first bracket. Seven digits
 * or more (an Icelandic number, with or without +354) and at most fifteen (the longest an
 * international number can be). Three- and four-digit numbers (112, 1700) pass too. A field may hold
 * several numbers, parted by „/“, a comma, a semicolon or „og“: each is read for itself, and each needs
 * seven digits or more, so that one number mistyped („555/1234“) is not taken for two short ones. An
 * extension after a number is not understood, and gets the notice.
 */
export function looksLikePhone(value: string): boolean {
  const parts = value.split(/[/,;]|(?<=\s)og(?=\s)/);
  return parts.every((part) => isPhoneNumber(part, parts.length === 1));
}

/** `alone`: the field's one number, which may be a three- or four-digit one. */
function isPhoneNumber(part: string, alone: boolean): boolean {
  const s = part.trim();
  if (!/^(\(\s*\+|\+)?[\d\s().\u2010-\u2013-]+$/.test(s)) return false;
  const digits = s.replace(/\D/g, '').length;
  return (alone && (digits === 3 || digits === 4)) || (digits >= 7 && digits <= 15);
}

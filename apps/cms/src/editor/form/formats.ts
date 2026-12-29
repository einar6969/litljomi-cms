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
 * A phone number as people write them: digits with spaces, hyphens, dots and brackets between them,
 * and one + at the front at most. Seven digits or more (an Icelandic number, with or without +354)
 * and at most fifteen (the longest an international number can be). Three- and four-digit numbers
 * (112, 1700) pass too. An extension after the number is not understood, and gets the notice.
 */
export function looksLikePhone(value: string): boolean {
  const s = value.trim();
  if (!/^\+?[\d\s().-]+$/.test(s)) return false;
  const digits = s.replace(/\D/g, '').length;
  return digits === 3 || digits === 4 || (digits >= 7 && digits <= 15);
}

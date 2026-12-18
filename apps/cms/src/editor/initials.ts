/** A name's initials, the first and the last: „Dagný Bjarnadóttir“ is DB. Empty without a name. */
export function initialsOf(name: string | null): string {
  if (!name) return '';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toUpperCase();
}

/** `n` is said in the singular: 1, 21 and 101, but not 11. */
const isSingular = (n: number): boolean => n % 10 === 1 && n % 100 !== 11;

const UNITS = ['B', 'KB', 'MB', 'GB'] as const;

/** A size as the library writes it („2,4 MB“): in steps of 1,024, one decimal at most, after a comma. The space never breaks. */
export function fileSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (unit < UNITS.length - 1 && Math.round(value * 10) / 10 >= 1024) {
    value /= 1024;
    unit += 1;
  }
  const rounded = unit === 0 ? String(Math.round(value)) : (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '').replace('.', ',');
  return `${rounded}\u00a0${UNITS[unit]}`;
}

/** „PDF, 2,4 MB, 18 síður“: what a visitor is told of a document before opening it. A part that isn't known is left out. */
export function fileFacts({ bytes, pages }: { bytes: number | null; pages: number | null }): string {
  const parts = ['PDF'];
  if (bytes !== null) parts.push(fileSize(bytes));
  if (pages !== null) parts.push(`${pages}\u00a0${isSingular(pages) ? 'síða' : 'síður'}`);
  return parts.join(', ');
}

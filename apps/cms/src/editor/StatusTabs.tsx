import Link from 'next/link';

type Props = {
  /** The tabs' name for a screen reader. */
  label: string;
  /** The list's own address. */
  base: string;
  /** The title search in force, kept when another status is chosen. */
  q: string;
  /** The status in force; '' is every status. */
  current: string;
  options: { value: string; label: string }[];
};

/** A tab's address: the list with the search kept and the status chosen. */
export function statusTabHref(base: string, q: string, status: string): string {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status) params.set('status', status);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

/**
 * The list's status filter: one link per status, so a click, Enter or a new tab applies it, with or
 * without JavaScript. The status in force is `aria-current`. On a narrow screen the row scrolls
 * sideways rather than wrap.
 */
export function StatusTabs({ label, base, q, current, options }: Props) {
  return (
    <nav aria-label={label} className="tabs">
      <ul>
        {options.map((option) => (
          <li key={option.value}>
            <Link href={statusTabHref(base, q, option.value)} prefetch={false} className="tab" aria-current={option.value === current ? 'true' : undefined}>
              {option.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

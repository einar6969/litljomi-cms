import type { Who } from '../activity-line';

/** A person's initials in a circle; Litljómi's is its cloud, and one nobody is named for is empty. Decorative: the name is beside it. */
export function Avatar({ who }: { who: Who }) {
  return (
    <span className={`home-av home-av-${who.tone}`} aria-hidden="true">
      {who.tone === 'litljomi' ? (
        <svg width="14" height="10" viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M5.5 13h9.5a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 4.8 6.2 3.4 3.4 0 0 0 5.5 13Z" />
        </svg>
      ) : (
        who.initials
      )}
    </span>
  );
}

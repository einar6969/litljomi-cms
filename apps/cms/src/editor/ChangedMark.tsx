import { namedAs, type People } from '@/editor/people';
import { t } from '@/i18n/is';

// The mark in a list on an entry somebody else has changed since the reader opened it (decision 117.13): a
// small neutral dot after the title, which never carries the meaning alone. „Birkir breytti, í gær, 16:20“ is
// there for a pointer and for a screen reader.

export function ChangedDot({ name, time }: { name: string; time: string }) {
  const text = t.people.changes.mark.replace('{name}', () => name).replace('{time}', () => time);
  // A character after a no-break space, not a box: it stays beside the title's last word where the title wraps.
  return (
    <>
      {'\u00a0'}
      <span className="changed-dot" title={text}>
        <span aria-hidden="true">•</span>
        <span className="sr-only"> {text}</span>
      </span>
    </>
  );
}

/** The dot once the names are read; before that it says „Annar ritstjóri“. */
export async function ChangedMark({ peoplePromise, id, time }: { peoplePromise: Promise<People>; id: string; time: string }) {
  return <ChangedDot name={namedAs(await peoplePromise, id).name} time={time} />;
}

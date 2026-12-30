import { namedIfRead, type People } from '@/editor/people';
import { Avatar } from './Avatar';

// Names on the start page. They wait on the secret-key lookup alone, each inside its own Suspense boundary,
// so a slow read of names never holds the page. Until they come, and where they can't be read, nobody is named.

type Props = { peoplePromise: Promise<People>; id: string };

/** „Birkir, í gær“ after a note, or its day alone. */
export async function WhoAndWhen({ peoplePromise, id, when }: Props & { when: string }) {
  const who = namedIfRead(await peoplePromise, id);
  return <>{who ? `${who.name}, ${when}` : when}</>;
}

/** Avatar and name at a row's end; below 768 px the avatar alone, the name still read out (app/styles). */
export async function Changer({ peoplePromise, id }: Props) {
  const who = namedIfRead(await peoplePromise, id);
  if (!who) return null;
  return (
    <span className="home-who">
      <Avatar who={who} />
      <span className="home-who-n">{who.name}</span>
    </span>
  );
}

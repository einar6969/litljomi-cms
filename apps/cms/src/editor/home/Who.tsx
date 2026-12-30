import { namedAs, type People } from '@/editor/people';
import { Avatar } from './Avatar';

// Names on the start page. They wait on the secret-key lookup alone, each inside its own Suspense boundary,
// so a slow read of names never holds the page. The fallback is what `namedAs` says of names it can't read.

type Props = { peoplePromise: Promise<People>; id: string };

export async function Name({ peoplePromise, id }: Props) {
  return <>{namedAs(await peoplePromise, id).name}</>;
}

/** Avatar and name at a row's end; below 768 px the avatar alone, the name still read out (app/styles). */
export async function Changer({ peoplePromise, id }: Props) {
  const who = namedAs(await peoplePromise, id);
  return (
    <span className="home-who">
      <Avatar who={who} />
      <span className="home-who-n">{who.name}</span>
    </span>
  );
}

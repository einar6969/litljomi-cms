import { initialsOf } from '@/editor/initials';
import { Icon } from '@/ui/Icon';

type Props = {
  /** The reader, another editor, or someone invited who is not an editor yet. */
  who: 'you' | 'other' | 'invite';
  /** The account's name; a person's icon stands in without one. */
  name?: string | null;
  /** The account page's own card shows the reader large. */
  large?: boolean;
};

/** A person on the account page, in the start page's avatar and colours (home.css). Decorative: the name or address is beside it. */
export function Face({ who, name = null, large = false }: Props) {
  return (
    <span className={`home-av home-av-${who} acct-face${large ? ' acct-face-lg' : ''}`} aria-hidden="true">
      {who === 'invite' ? <Icon name="mail" /> : initialsOf(name) || <Icon name="user" />}
    </span>
  );
}

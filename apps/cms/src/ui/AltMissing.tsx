import { t } from '@/i18n/is';
import { Icon } from './Icon';

/**
 * The alt-text warning's badge (Phase C, shared): an image used without a description. A nudge,
 * never a block: an empty alt text is how an editor marks an image as decoration. `short` is the
 * library card's („Alt vantar“), over its thumbnail.
 */
export function AltMissing({ short = false, id }: { short?: boolean; id?: string }) {
  return (
    <span className={short ? 'alt-missing alt-missing-card' : 'alt-missing'} id={id}>
      <Icon name="warning" />
      {short ? t.library.altMissing : t.editor.image.altMissing}
    </span>
  );
}

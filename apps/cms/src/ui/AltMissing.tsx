import { t } from '@/i18n/is';
import { Icon } from './Icon';

/**
 * The alt-text warning's badge (Phase C, shared): an image used without a description. A nudge,
 * never a block: an empty alt text is how an editor marks an image as decoration.
 */
export function AltMissing() {
  return (
    <span className="alt-missing">
      <Icon name="warning" />
      {t.editor.image.altMissing}
    </span>
  );
}

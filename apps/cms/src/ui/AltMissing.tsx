import { t } from '@/i18n/is';
import { Icon } from './Icon';

/**
 * The alt-text warning's badge (Phase C, shared): an image used without a description, under its
 * field. A nudge, never a block. An image marked as decoration has its answer and is given none. The
 * library's cards carry no such badge (Einar, 2026-12-28): there it is read with the card, and the
 * „Vantar alt-texta“ tab lists and counts the images.
 */
export function AltMissing({ id }: { id?: string }) {
  return (
    <span className="alt-missing" id={id}>
      <Icon name="warning" />
      {t.editor.image.altMissing}
    </span>
  );
}

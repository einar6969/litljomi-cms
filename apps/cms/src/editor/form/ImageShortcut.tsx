'use client';

import { AssetCrop } from '@/editor/media/asset-view';
import { Icon } from '@/ui/Icon';
import { FormLink } from './leaving';
import { useEditorTenant } from './tenant-context';

/** A way from one form to an image that belongs to another (`TypeDefinition.shortcuts`), as the page prepared it. */
export type FormShortcut = {
  /** The field it follows. */
  after: string;
  label: string;
  /** The form the image is on, in the module's words. */
  where: string;
  href: string;
  /** The image in that form's draft, or null when it has none. */
  asset: string | null;
  ratio: number;
};

/** The shortcut: the image as it is now, its name, and the form it is edited on. */
export function ImageShortcut({ shortcut }: { shortcut: FormShortcut }) {
  const tenant = useEditorTenant();
  return (
    <FormLink href={shortcut.href} className="shortcut">
      <AssetCrop tenantSlug={tenant.slug} id={shortcut.asset} ratio={shortcut.ratio} />
      <span className="shortcut-t">
        <span>{shortcut.label}</span>
        <span className="help">{shortcut.where}</span>
      </span>
      <Icon name="arrowRight" />
    </FormLink>
  );
}

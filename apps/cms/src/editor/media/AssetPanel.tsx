'use client';

import { useRouter } from 'next/navigation';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { Dialog } from '@/ui/Dialog';
import { AssetDetail } from './AssetDetail';

const WIDE = '(min-width: 1024px)';

const subscribe = (change: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
};

type Props = Omit<ComponentProps<typeof AssetDetail>, 'sheet' | 'closeHref'> & { closeHref: string };

/**
 * A file's details in the library (Phase C, M1): from 1024 px the panel beside the files; below,
 * a sheet (ui/Dialog) over them, so the grid stays where it was. Closing either goes to the library
 * without `?file=`. The server renders the panel; without JavaScript, or until the page has loaded,
 * a narrow screen shows it in the files' place (app/styles), as before.
 */
export function AssetPanel(props: Props) {
  const router = useRouter();
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => true);
  if (wide) return <AssetDetail {...props} />;
  return (
    <Dialog title={props.file.filename} shape="panel" className="lib-sheet-dlg" onClosed={() => router.push(props.closeHref, { scroll: false })} testId="asset-sheet">
      {() => <AssetDetail {...props} sheet />}
    </Dialog>
  );
}

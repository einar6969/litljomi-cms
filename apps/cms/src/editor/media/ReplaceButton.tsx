'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { EditorTenantProvider } from '../form/tenant-context';
import type { PickKind } from './file-kind';
import { LibraryPicker } from './LibraryPicker';
import { ReplaceFile } from './ReplaceFile';

type Props = { tenantId: string; tenantSlug: string; file: { id: string; filename: string; kind: PickKind } };

/**
 * „Skipta um skrá“ in a file's details (MD-02): the file to put in its place is chosen in the library, or
 * uploaded there, and the dialog then shows what would change (`ReplaceFile`).
 */
export function ReplaceButton({ tenantId, tenantSlug, file }: Props) {
  const router = useRouter();
  const button = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const [to, setTo] = useState<string | null>(null);
  return (
    <>
      <Button ref={button} size="sm" className="lib-replace" aria-haspopup="dialog" onClick={() => setPicking(true)}>
        {t.library.replace.title}
      </Button>
      {picking ? (
        <EditorTenantProvider value={{ id: tenantId, slug: tenantSlug }}>
          <LibraryPicker mode="one" kind={file.kind} fieldLabel={file.filename} inPlaceOf={file.id} returnFocus={button} onClose={() => setPicking(false)} onPick={([picked]) => picked && setTo(picked.id)} />
        </EditorTenantProvider>
      ) : null}
      {to !== null && !picking ? (
        <ReplaceFile
          tenantId={tenantId}
          tenantSlug={tenantSlug}
          from={file.id}
          to={to}
          returnFocus={button}
          onClosed={(changed) => {
            setTo(null);
            if (changed) router.refresh();
          }}
        />
      ) : null}
    </>
  );
}

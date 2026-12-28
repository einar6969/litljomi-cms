'use client';

import { useRef, useState } from 'react';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { readFilePublication } from './publication-reads';
import { DETAILS_SAVED_EVENT, lineWaits, saveLine, type FileRow, type Line } from './publication-state';
import { usePolled } from './use-polled';

/**
 * The line after a save of one file's focal point outside its panel (an image's panel in an entry's
 * form; stage 6): `saved(version)` after each save, with the version `api.save_asset_detail_fields` returned.
 * The file's state is read as the library's panel reads it (`api.asset_publication`), only where the
 * tenant's automatic releases are on (`enabled`); until a read says the site shows the file, the line
 * is the save alone, so nothing is claimed that has not been read.
 */
export function useFileLine(tenantId: string | undefined, assetId: string | null, enabled: boolean): { line: Line | null; saved: (version: number | null) => void } {
  const [last, setLast] = useState<{ assetId: string; version: number | null } | null>(null);
  const [run, setRun] = useState(0);
  const on = enabled && tenantId !== undefined && assetId !== null;
  const current = last !== null && last.assetId === assetId ? last : null;
  const shown = useRef<Line | null>(null);
  // A read of another file (the image was replaced since) says nothing of this one.
  const lineOf = (row: FileRow | undefined): Line | null =>
    current === null ? null : saveLine(current.version, row?.asset_id === current.assetId ? row : undefined, { enabled: on, tracked: false, last: shown.current });
  const { value: row } = usePolled<FileRow | undefined>(async () => (await readFilePublication(createBrowserEditorClient(), tenantId!, assetId!)).find((r) => r.asset_id === assetId), {
    run,
    initial: undefined,
    key: assetId ?? '',
    pace: (value) => {
      const line = lineOf(value);
      return line === null || !lineWaits(line) ? false : line.kind === 'late' ? 'seldom' : 'soon';
    },
  });
  const line = lineOf(row);
  shown.current = line;
  return {
    line,
    saved: (version) => {
      if (assetId === null) return;
      setLast({ assetId, version });
      if (on && version !== null) {
        setRun((n) => n + 1);
        window.dispatchEvent(new CustomEvent(DETAILS_SAVED_EVENT, { detail: { assetId } }));
      }
    },
  };
}

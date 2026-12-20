// What a release changed (decision 107, point 4; spec §7.1): the entries whose delivered record is
// not what the release before it delivered. The build records them (api.worker_record_release_changes)
// so that what is proven on a site can follow what changed, whoever or whatever caused the release:
// a publish, a file's caption, a referenced entry's title.
import type { Bundle } from '@litljomi/cms-sdk';

export type ReleaseChange = {
  entryId: string;
  change: 'added' | 'changed' | 'removed';
  /** The entry's content hash in the new bundle; null for an entry the release removed. */
  contentHash: string | null;
};

/** Every entry of a bundle with its content hash, by entry id, across all types. */
function hashes(bundle: Bundle | null): Map<string, string> {
  const byId = new Map<string, string>();
  for (const list of Object.values(bundle?.entries ?? {})) {
    for (const entry of list) byId.set(entry.id, entry.contentHash);
  }
  return byId;
}

/**
 * The comparison of `bundle` with `previous`, the delivered bundle it replaces (null for a tenant's
 * first release): an entry only the new one holds is `added`, one both hold with another content
 * hash is `changed`, one only the previous holds is `removed`. An entry whose hash is the same is
 * not listed: the hash covers the whole delivered record (§7.2), so nothing a site shows of it
 * differs. In entry id order, each entry once.
 */
export function releaseChanges(previous: Bundle | null, bundle: Bundle): ReleaseChange[] {
  const before = hashes(previous);
  const after = hashes(bundle);
  const changes: ReleaseChange[] = [];
  for (const [entryId, contentHash] of after) {
    const was = before.get(entryId);
    if (was === undefined) changes.push({ entryId, change: 'added', contentHash });
    else if (was !== contentHash) changes.push({ entryId, change: 'changed', contentHash });
  }
  for (const entryId of before.keys()) {
    if (!after.has(entryId)) changes.push({ entryId, change: 'removed', contentHash: null });
  }
  return changes.sort((a, b) => (a.entryId < b.entryId ? -1 : a.entryId > b.entryId ? 1 : 0));
}

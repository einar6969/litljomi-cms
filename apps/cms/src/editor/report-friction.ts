// The browser's side of the friction record (SV-10): tells the server a reason from the fixed list, and
// never waits for it or fails with it.
import { recordPageErrorAction, recordPublishRefusedAction, recordUploadRejectedAction } from '@/app/friction-actions';
import type { FrictionReason } from './friction';

/** Sends one count and forgets it. */
function send(action: () => Promise<void>): void {
  try {
    action().catch(() => undefined);
  } catch {
    // Not counted.
  }
}

type UploadReason = Exclude<FrictionReason<'upload_rejected'>, 'other'>;
const refused = new Set<UploadReason>();

/**
 * A file the check before upload refused, by the word `uploadRefusalOf` gives. Files refused together (a drop of forty) are one refusal per
 * reason: the record counts how often an editor is stopped, and server actions go one at a time, so forty
 * would hold up a save.
 */
export function reportUploadRejected(reason: UploadReason): void {
  if (refused.size === 0)
    queueMicrotask(() => {
      const reasons = [...refused];
      refused.clear();
      for (const each of reasons) send(() => recordUploadRejectedAction(each));
    });
  refused.add(reason);
}

export const reportPublishRefused = (reason: FrictionReason<'publish_refused'>): void => send(() => recordPublishRefusedAction(reason));

export const reportPageError = (): void => send(() => recordPageErrorAction());

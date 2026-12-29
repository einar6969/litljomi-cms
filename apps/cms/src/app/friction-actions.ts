'use server';

import { z } from 'zod';
import { FRICTION, type FrictionReason } from '@/editor/friction';
import { recordFriction } from '@/editor/server/friction';
import { createEditorClient } from '@/lib/supabase/server';

// What only the browser sees of the friction record (SV-10; editor/friction.ts): a file refused before it
// was uploaded, a publish the worker refused after its request was answered, and a page that failed. Every
// export is an endpoint any visitor can call with any argument, so the reason is checked against its list
// and anything else is dropped. Nothing of the request is stored or logged; the database takes a count
// only from a signed-in user with a membership. They answer nothing, whatever happened.

const uploadReason = z.enum(['type', 'size']);
const publishReason = z.enum(FRICTION.publish_refused);

/** A file refused by the check before upload. */
export async function recordUploadRejectedAction(reason: z.infer<typeof uploadReason>): Promise<void> {
  const known = uploadReason.safeParse(reason);
  if (!known.success) return;
  try {
    recordFriction(await createEditorClient(), 'upload_rejected', known.data);
  } catch {
    // Not counted.
  }
}

/** A publish this page requested that ended before its commit (`publishRefusalOf`). */
export async function recordPublishRefusedAction(reason: FrictionReason<'publish_refused'>): Promise<void> {
  const known = publishReason.safeParse(reason);
  if (!known.success) return;
  try {
    recordFriction(await createEditorClient(), 'publish_refused', known.data);
  } catch {
    // Not counted.
  }
}

/** The error page was shown (app/error.tsx, the one error boundary there is). */
export async function recordPageErrorAction(): Promise<void> {
  try {
    recordFriction(await createEditorClient(), 'page_error', 'page');
  } catch {
    // Not counted.
  }
}

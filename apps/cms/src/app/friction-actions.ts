'use server';

import { z } from 'zod';
import { FRICTION, type Friction, type FrictionReason } from '@/editor/friction';
import { hasSession } from '@/editor/server/entry-context';
import { recordFriction } from '@/editor/server/friction';
import { createEditorClient } from '@/lib/supabase/server';

// What only the browser sees of the friction record (SV-10; editor/friction.ts): a file refused before it
// was uploaded, a publish the worker refused after its request was answered, and a page that failed. Every
// export is an endpoint any visitor can call with any argument, so the reason is checked against its list
// and anything else is dropped, and a visitor without a session causes no database call. Nothing of the
// request is stored or logged; the database takes a count only from a user with a membership. They answer nothing, whatever happened.

const uploadReason = z.enum(['type', 'type_heic', 'size']);
const publishReason = z.enum(FRICTION.publish_refused);

/** Counts with the signed-in user's own session; without one, nothing. */
async function count(...friction: Friction): Promise<void> {
  try {
    const client = await createEditorClient();
    if (await hasSession(client)) recordFriction(client, ...friction);
  } catch {
    // Not counted.
  }
}

/** A file refused by the check before upload (`uploadRefusalOf`). */
export async function recordUploadRejectedAction(reason: z.infer<typeof uploadReason>): Promise<void> {
  const known = uploadReason.safeParse(reason);
  if (known.success) await count('upload_rejected', known.data);
}

/** A publish this page requested that ended before its commit (`publishRefusalOf`). */
export async function recordPublishRefusedAction(reason: FrictionReason<'publish_refused'>): Promise<void> {
  const known = publishReason.safeParse(reason);
  if (known.success) await count('publish_refused', known.data);
}

/** The error page was shown (app/error.tsx, the one error boundary there is). */
export async function recordPageErrorAction(): Promise<void> {
  await count('page_error', 'page');
}

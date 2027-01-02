'use server';

import { z } from 'zod';
import type { Address, AddressResult } from '@/editor/address';
import { chooseAddress, giveUpAddress, readAddress } from '@/editor/server/chosen-address';
import { hasSession } from '@/editor/server/entry-context';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';

// An address chosen before the first publication (decision 122.6). Every export is an endpoint any signed-in user can
// call with any arguments: each validates them, takes the tenant and the type from the entry as the caller's own session reads
// it, asks the tenant's module whether the type allows it, and lets RLS and `api.choose_slug` decide the rest. None
// publishes, and none changes a draft.

const id = z.uuid();
/** More than an address holds, and no more than a title does: what is over the limit is cut, as an automatic address is. */
const typed = z.string().max(500);

async function changing(entryId: string, change: (client: SupabaseClient, entryId: string) => Promise<AddressResult>): Promise<AddressResult> {
  const args = id.safeParse(entryId);
  if (!args.success) return { ok: false, code: 'error' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    return await change(client, args.data);
  } catch {
    return { ok: false, code: 'error' };
  }
}

/** The last part of the address, as it was typed; it is made into a slug here. */
export async function chooseAddressAction(entryId: string, text: string): Promise<AddressResult> {
  const words = typed.safeParse(text);
  if (!words.success) return { ok: false, code: 'error' };
  return changing(entryId, (client, entry) => chooseAddress(client, entry, words.data));
}

/** The address follows the title again. */
export async function automaticAddressAction(entryId: string): Promise<AddressResult> {
  return changing(entryId, giveUpAddress);
}

/** The address as it is now: null where it can't be chosen (any more), undefined when it could not be read. */
export async function readAddressAction(entryId: string): Promise<Address | null | undefined> {
  const args = id.safeParse(entryId);
  if (!args.success) return undefined;
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return undefined;
    return await readAddress(client, args.data);
  } catch {
    return undefined;
  }
}

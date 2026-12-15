'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { acceptInvitationAsVisitor } from '@/privileged/editors/editors-route';

/**
 * „Samþykkja boð“: accepts the one invitation the button is for, and opens its tenant. Anything the
 * database doesn't accept (cancelled, expired, another address's) comes back to the page, which then
 * shows what is still valid. The invitation's id alone gives nothing: the account is the one Auth
 * verifies, and the invitation must be to its address (privileged/editors).
 */
export async function acceptInvitationAction(formData: FormData): Promise<void> {
  redirect(await accept(formData.get('id')));
}

async function accept(value: FormDataEntryValue | null): Promise<string> {
  const id = z.uuid().safeParse(value);
  if (!id.success) return '/invitation';
  try {
    const answer = await acceptInvitationAsVisitor(id.data);
    if (answer.result === 'auth') return '/login?next=/invitation';
    return answer.result === 'not_found' ? '/invitation' : `/t/${encodeURIComponent(answer.slug)}`;
  } catch (error) {
    console.error('[editors] accepting an invitation failed:', error instanceof Error ? error.message.slice(0, 200) : 'unknown error');
    return '/invitation';
  }
}

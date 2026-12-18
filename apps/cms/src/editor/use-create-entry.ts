'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createEntryAction } from '@/app/(editor)/t/[tenant]/actions';
import { entryHref } from './entry-url';

/** Makes an empty entry of a type and opens it: the list's button, the start page's menu and the search. */
export function useCreateEntry(tenantSlug: string): { state: 'idle' | 'creating' | 'failed'; create: (type: string) => Promise<boolean> } {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'creating' | 'failed'>('idle');
  const create = async (type: string) => {
    if (state === 'creating') return false;
    setState('creating');
    try {
      const { entryId } = await createEntryAction(tenantSlug, type);
      router.push(entryHref(tenantSlug, type, { id: entryId }));
      return true;
    } catch {
      setState('failed');
      return false;
    }
  };
  return { state, create };
}

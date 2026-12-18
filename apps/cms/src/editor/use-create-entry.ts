'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { createEntryAction } from '@/app/(editor)/t/[tenant]/actions';
import { entryHref } from './entry-url';

export type CreateState = 'idle' | 'creating' | 'failed';

/** Makes an empty entry of a type and opens it: the list's button, the start page's menu and the search. */
export function useCreateEntry(tenantSlug: string): { state: CreateState; create: (type: string) => Promise<boolean>; clear: () => void } {
  const router = useRouter();
  const [state, setState] = useState<CreateState>('idle');
  // Known at once, where the state is known a render later: two presses in a row make one entry.
  const busy = useRef(false);
  const create = async (type: string) => {
    if (busy.current) return false;
    busy.current = true;
    setState('creating');
    try {
      const { entryId } = await createEntryAction(tenantSlug, type);
      router.push(entryHref(tenantSlug, type, { id: entryId }));
      return true;
    } catch {
      busy.current = false;
      setState('failed');
      return false;
    }
  };
  /** Forgets a failure that was said. */
  const clear = useCallback(() => setState((was) => (was === 'failed' ? 'idle' : was)), []);
  return { state, create, clear };
}

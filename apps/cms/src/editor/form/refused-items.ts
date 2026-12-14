'use client';

import { createContext, useContext } from 'react';

/** The event a refusal's link sends to a list item it names, so that a closed item opens. */
export const OPEN_ITEM_EVENT = 'ritill:open-item';

export const NONE: ReadonlySet<number> = new Set();

/**
 * R16: the positions of the items a refused publish names in the top-level list field it wraps
 * (EntryForm), for the list to give them the error look. Nested lists see none.
 */
export const RefusedItems = createContext<ReadonlySet<number>>(NONE);

export const useRefusedItems = () => useContext(RefusedItems);

'use client';

import { createContext, useContext } from 'react';

/** The event a refusal's link sends to a list item it names, for a list that closes its items to open it. */
export const OPEN_ITEM_EVENT = 'ritill:open-item';

export const NONE: ReadonlySet<string> = new Set();

/**
 * R16: the keys (`_key`) of the items a refused publish names in the top-level field it wraps, a list or a
 * group that holds one (EntryForm), for the list to give them the error look, wherever they have moved. A
 * list inside an item sees none.
 */
export const RefusedItems = createContext<ReadonlySet<string>>(NONE);

export const useRefusedItems = () => useContext(RefusedItems);

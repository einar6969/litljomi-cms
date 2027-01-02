// The address an entry will have on its site, until its first publication (decision 122.6; docs/plans/chosen-address.md).

/** `slug` stands between `before` and `after`, which are the site's and the type's own. Null: the entry has none yet. `chosen`: an editor chose it; else it follows the title. */
export type Address = { before: string; after: string; slug: string | null; chosen: boolean };

/** What a page was showing of the address when a publication was asked for there, for the server to hold against what it is then. */
export type ShownAddress = Pick<Address, 'slug' | 'chosen'>;

/** The whole address with this as its slug. */
export const addressWith = ({ before, after }: Pick<Address, 'before' | 'after'>, slug: string): string => `${before}${slug}${after}`;

/**
 * Why an address was not changed. `empty`: nothing is left of what was typed. `taken`: another entry has it. `published`: it is locked
 * for good. `scheduled`: a time is set for the publication. `publishing`: one is on its way.
 */
export type AddressRefusal = 'empty' | 'taken' | 'published' | 'scheduled' | 'publishing' | 'auth' | 'error';
/** `address`: as it is after the change; null where the entry has been published since, undefined where the change was made and it could not be read after it. */
export type AddressResult = { ok: true; address: Address | null | undefined } | { ok: false; code: AddressRefusal };

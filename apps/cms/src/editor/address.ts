import { slugBase } from './slug';

// The address an entry will have on its site, until its first publication (decision 122.6; docs/plans/chosen-address.md).

/**
 * `slug` stands between `before` and `after`, which are the site's and the type's own. Null: the entry has none yet. `chosen`: an editor
 * chose it; else it follows the title. `offered` false: the module no longer lets one be chosen, and the one that was can only be given up.
 */
export type Address = { before: string; after: string; slug: string | null; chosen: boolean; offered: boolean };
/** What reading it answers: why there is none to choose, or null where there never was for this entry. */
export type AddressRead = Address | 'published' | 'trashed' | null;
export const isAddress = (read: AddressRead | undefined): read is Address => typeof read === 'object' && read !== null;

/** What a page was showing of the address when a publication was asked for there, for the server to hold against what it is then. */
export type ShownAddress = Pick<Address, 'slug' | 'chosen'>;

/** The whole address with this as its slug. */
export const addressWith = ({ before, after }: Pick<Address, 'before' | 'after'>, slug: string): string => `${before}${slug}${after}`;

/** Why an entry has no address yet: it has no title, its title holds nothing an address is made of, or it waits for the next save. */
export const whyNone = (title: unknown): 'untitled' | 'unusable' | 'unsaved' =>
  typeof title !== 'string' || title.trim() === '' ? 'untitled' : slugBase(title) === '' ? 'unusable' : 'unsaved';

/**
 * Why an address was not changed. `empty`: nothing is left of what was typed. `taken`: another entry has it. `published`: it is locked
 * for good. `trashed`: the entry is in the trash. `scheduled`: a time is set for the publication. `publishing`: one is on its way.
 */
export type AddressRefusal = 'empty' | 'taken' | 'published' | 'trashed' | 'scheduled' | 'publishing' | 'auth' | 'error';
/** `address`: as it is after the change; undefined where the change was made and it could not be read after it. */
export type AddressResult = { ok: true; address: AddressRead | undefined } | { ok: false; code: AddressRefusal };

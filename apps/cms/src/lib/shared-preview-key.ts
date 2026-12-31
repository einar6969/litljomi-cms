import 'server-only';

/** The key of a shared preview (architecture §7.5): made and hashed as every link's is (./link-key.ts). */
export { linkKeyHash as sharedPreviewKeyHash, newLinkKey as newSharedPreviewKey } from './link-key';

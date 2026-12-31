/**
 * What the links for somebody without an account share (architecture §7.5, §8.1): a shared preview's
 * (lib/shared-preview.ts) and a photo request's (lib/photo-request.ts). The key is the fragment of the
 * address, which no server, log or `Referer` is given.
 */

/** 32 bytes in base64url. */
export const LINK_KEY = /^[A-Za-z0-9_-]{43}$/;

/**
 * Whether a text shows anything. A name of nothing but spaces, joiners, marks of direction or the letters Unicode has
 * to show as nothing would stand in the editor as an answer from nobody. What is around a visible letter is left as it
 * is: an emoji can be several letters with joiners between them.
 */
export const showsSomething = (text: string): boolean => /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Cs}\p{M}\u2800]/u.test(text);

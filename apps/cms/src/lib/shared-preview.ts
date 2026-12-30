/**
 * „Deila forskoðun“ (architecture §7.5): what the editor, the reader's page and the server agree on. Its
 * limits are the database's (20270104100000_shared_preview.sql); these are asked first, for the words.
 */

/** 32 bytes in base64url. */
export const SHARED_PREVIEW_KEY = /^[A-Za-z0-9_-]{43}$/;

export const SHARED_PREVIEW_PATH = '/shared-preview';

/** The key is the fragment, which no server, log or `Referer` is given. */
export const sharedPreviewAddress = (origin: string, key: string): string => `${origin}${SHARED_PREVIEW_PATH}#${key}`;

export const QUESTION_MAX = 500;
export const ANSWER_NAME_MAX = 80;
export const ANSWER_COMMENT_MAX = 2000;

/**
 * Whether a text shows anything. A name of nothing but spaces, joiners, marks of direction or the letters Unicode has
 * to show as nothing would stand in the editor as an answer from nobody. What is around a visible letter is left as it
 * is: an emoji can be several letters with joiners between them.
 */
export const showsSomething = (text: string): boolean => /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Cs}\p{M}\u2800]/u.test(text);

export type Verdict = 'ok' | 'change';

/** What the reader's page is told of an open link. `copy` is the number of the copy it shows. */
export type SharedPreviewInfo = { workspace: string; question: string; copy: number };

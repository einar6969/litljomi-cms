/**
 * The photo request link (MD-10; decision 120; architecture §8.1): what the editor, the sender's page and
 * the server agree on. Its limits are the database's (20270105100000_photo_request.sql) and the bucket's;
 * these are asked first, for the words.
 */

export const PHOTO_REQUEST_PATH = '/photo-request';

/** The key is the fragment, which no server, log or `Referer` is given. */
export const photoRequestAddress = (origin: string, key: string): string => `${origin}${PHOTO_REQUEST_PATH}#${key}`;

export const ASKED_MAX = 500;
export const SENDER_NAME_MAX = 80;
export const PHOTO_MAX_BYTES = 20_971_520;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** Places to a request, whatever became of them, and requests to a site at a time. */
export const PLACES_MAX = 40;
export const REQUESTS_MAX = 10;
/** The last day of a request: how many days from today it is unless the editor chooses another, and at most. */
export const LAST_DAY_DEFAULT = 14;
export const LAST_DAY_MAX = 29;
/** The smallest width and height that can be asked for, in pixels, at most. */
export const MIN_SIDE_MAX = 20_000;

export const SHAPES = ['landscape', 'portrait', 'square'] as const;
export type Shape = (typeof SHAPES)[number];

/** What the sender's page is told of an open request. `last_day` is `YYYY-MM-DD`, open to its end. */
export type PhotoRequestInfo = {
  workspace: string;
  asked: string;
  last_day: string;
  shape: Shape | null;
  min_width: number | null;
  min_height: number | null;
  places_left: number;
};

/**
 * A place for one file: `url` is where the page puts it (`PUT`, the file as the body, its type as
 * `content-type`), within two hours. Null: the file of this place has come already, so the page says so
 * (`arrived`) and sends nothing.
 */
export type PhotoPlace = { place: string; url: string | null };

/** Why a file that came was refused: over 20 MB, none of the three types, or one of them that is broken or beyond the limits. */
export type PhotoRefusal = 'size' | 'type' | 'unreadable';

/**
 * What the page is told when it says that a file has arrived:
 *   received   it is with the editors of the site
 *   pending    not judged now: it is being read, or too many wait for that and nobody has looked whether the file is
 *              there. A page that knows that it came needs do no more; one that doesn't asks again
 *   missing    no file has come for this place: ask for another address for it
 *   refused    it was refused; `reason`, the first time it is told
 *   gone       this place takes no file any more: ask for a new one
 */
export type PhotoArrival = { result: 'received' | 'pending' | 'missing' | 'gone' } | { result: 'refused'; reason: PhotoRefusal | null };

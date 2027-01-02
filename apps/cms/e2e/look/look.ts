// What the content setup leaves for the pictures, and where the pictures go (both gitignored).
import { join } from 'node:path';
import sharp from 'sharp';
import { withComment } from '../support/pictures';
import { SESSION_DIR } from '../support/session';

/**
 * `asset`: a file the published project uses, so its panel shows the note about the site. `changed`: a
 * published project with changes saved since; `draft`: one never published (the publishing controls);
 * `pending`: another file, with a change on its way to the site (stage 6); `bare`: a draft with no picture,
 * so not all that publishing needs (the readiness line).
 * `lost`, `unsure`: projects of the two notices about what was left unsaved, which nothing else saves into.
 * `scan`: a PDF of pictures alone. `run`: what the pictures of this content were made with (`picture`).
 * `noted`: a project with notes that the other editor saved last and has open (look-notes).
 * `leaving`: a published project with a time set to leave the site (decision 113.1).
 * `locked`: a project with a time set to be published, and one to leave the site after it.
 * `clean`, `dirty`, `refused`, `waiting`:
 * projects with a week's history (stage 7; console-admin's look-history).
 */
export type LookIds = { leaving: string; locked: string; clean: string; dirty: string; refused: string; waiting: string; project: string; asset: string; changed: string; draft: string; bare: string; pending: string; replaced: string; lost: string; unsure: string; noted: string; scan: string; run: string };
export const LOOK_SESSION = join(SESSION_DIR, 'look.json');
export const LOOK_IDS = join(SESSION_DIR, 'look-ids.json');
/**
 * The demo tenant's side, for what the form guides by (increment 3a; only the demo module has each of
 * these): `help`, a workshop that ends before it starts; `near` and `over`, a video's title close to its
 * limit and past it; `target`, an introduction with a length to aim for; `gallery`, a picture too small
 * for its place beside one that is not; `alt`, another such gallery, for a paste into its alt text.
 * `share`, `shared`: events to share a preview of, the second with a link and answers; `sharedAt`, `endedAt`: the addresses of its
 * link and of one that has ended. `askedAt`, `askedClosedAt`: the addresses of a photo request that is open, and of one that is closed.
 */
export type LookDemoIds = { share: string; shared: string; sharedAt: string; endedAt: string; help: string; near: string; over: string; target: string; gallery: string; alt: string; address: string; chosen: string; askedAt: string; askedClosedAt: string; lightMark: string; darkMark: string; lightFile: string };
/** An editor who is the only one of their site: the seed's labak (the others' looks give their sites a second). */
export const LOOK_ALONE_SESSION = join(SESSION_DIR, 'look-alone.json');
export const LOOK_DEMO_SESSION = join(SESSION_DIR, 'look-demo.json');
export const LOOK_DEMO_IDS = join(SESSION_DIR, 'look-demo-ids.json');
export const LOOK_SHOTS = join(import.meta.dirname, '..', '..', 'e2e-screenshots', 'look');

/** The content's pictures: the same bytes for the same run, so one can be chosen again and be recognised, and others for the next. */
export const picture = async (i: number, run: string) => {
  const hill = (y: number, light: number) => `<path d="M0 ${y} Q ${250 + i * 70} ${y - 220} 640 ${y - 20} T 1200 ${y - 60} V 900 H 0 Z" fill="hsl(${90 + i * 14} 30% ${light}%)"/>`;
  const jpeg = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="hsl(${195 + i * 6} 45% 80%)"/>${hill(520, 58)}${hill(640, 44)}${hill(780, 30)}</svg>`)).jpeg().toBuffer();
  return withComment(jpeg, run);
};

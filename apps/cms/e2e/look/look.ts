// What the content setup leaves for the pictures, and where the pictures go (both gitignored).
import { join } from 'node:path';
import { SESSION_DIR } from '../support/session';

/**
 * `asset`: a file the published project uses, so its panel shows the note about the site. `changed`: a
 * published project with changes saved since; `draft`: one never published (the publishing controls);
 * `pending`: another file, with a change on its way to the site (stage 6); `bare`: a draft with no picture,
 * so not all that publishing needs (the readiness line).
 * `lost`, `unsure`: projects of the two notices about what was left unsaved, which nothing else saves into.
 * `clean`, `dirty`, `refused`, `waiting`:
 * projects with a week's history (stage 7; console-admin's look-history).
 */
export type LookIds = { clean: string; dirty: string; refused: string; waiting: string; project: string; asset: string; changed: string; draft: string; bare: string; pending: string; replaced: string; lost: string; unsure: string };
export const LOOK_SESSION = join(SESSION_DIR, 'look.json');
export const LOOK_IDS = join(SESSION_DIR, 'look-ids.json');
/**
 * The demo tenant's side, for what the form guides by (increment 3a; only the demo module has each of
 * these): `help`, a workshop that ends before it starts; `near` and `over`, a video's title close to its
 * limit and past it; `target`, an introduction with a length to aim for; `gallery`, a picture too small
 * for its place beside one that is not; `alt`, another such gallery, for a paste into its alt text.
 */
export type LookDemoIds = { help: string; near: string; over: string; target: string; gallery: string; alt: string };
export const LOOK_DEMO_SESSION = join(SESSION_DIR, 'look-demo.json');
export const LOOK_DEMO_IDS = join(SESSION_DIR, 'look-demo-ids.json');
export const LOOK_SHOTS = join(import.meta.dirname, '..', '..', 'e2e-screenshots', 'look');

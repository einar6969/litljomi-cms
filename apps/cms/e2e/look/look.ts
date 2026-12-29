// What the content setup leaves for the pictures, and where the pictures go (both gitignored).
import { join } from 'node:path';
import { SESSION_DIR } from '../support/session';

/**
 * `asset`: a file the published project uses, so its panel shows the note about the site. `changed`: a
 * published project with changes saved since; `draft`: one never published (the publishing controls);
 * `pending`: another file, with a change on its way to the site (stage 6); `bare`: a draft with no picture,
 * so not all that publishing needs (the readiness line).
 `clean`, `dirty`, `refused`, `waiting`:
 * projects with a week's history (stage 7; console-admin's look-history).
 */
export type LookIds = { clean: string; dirty: string; refused: string; waiting: string; project: string; asset: string; changed: string; draft: string; bare: string; pending: string };
export const LOOK_SESSION = join(SESSION_DIR, 'look.json');
export const LOOK_IDS = join(SESSION_DIR, 'look-ids.json');
export const LOOK_SHOTS = join(import.meta.dirname, '..', '..', 'e2e-screenshots', 'look');

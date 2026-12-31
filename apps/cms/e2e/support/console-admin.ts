// The platform_admin persona's side of console.spec.ts, on the local stack. The steps need the
// stack's secret key, which these tests never hold or name, so they run in
// tests/integration/scripts/console-admin.ts (as the global setup does the seed), with this Node
// binary and the CLIs' network calls off. Each prints one line of JSON, never the secret key, a
// password or a session (recoveryTokenHash's step prints a one-time link token, arrangeTotpAdmin's a
// throwaway account's TOTP secret).
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { NO_CLI_NETWORK_ENV } from './local';
import type { E2ePersona } from './personas';

const repoRoot = join(import.meta.dirname, '..', '..', '..', '..');
const script = join(repoRoot, 'tests', 'integration', 'scripts', 'console-admin.ts');

async function run<T>(step: string, arg?: string): Promise<T> {
  const child = spawn(process.execPath, [script, step, ...(arg === undefined ? [] : [arg])], {
    cwd: repoRoot,
    env: { ...process.env, ...NO_CLI_NETWORK_ENV },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
  const code = await new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (exitCode, signal) => resolve(exitCode ?? (signal ? 1 : 0)));
  });
  if (code !== 0) throw new Error(`console-admin.ts ${step} failed (exit ${code})`);
  return JSON.parse(output) as T;
}

/** Removes the admin's factors and sessions, so a rerun on the same stack enrols from nothing. */
export const resetAdmin = () => run<{ reset: true }>('reset');

/** Adds the console pages' fixture tenants (an active one with failures, a suspended one). */
export const arrangePages = () => run<{ arranged: true }>('arrange-pages');

/** Removes them again. */
export const cleanPages = () => run<{ cleaned: true }>('clean-pages');

/** Turns the demo tenant's seeded site off or on again, for the overview without an active site. */
export const setDemoSiteActive = (active: boolean) => run<{ active: boolean }>('set-demo-site', active ? 'on' : 'off');

/** Withdraws the demo tenant's live singleton entry of a type and moves it to the trash, so the type's next open is a first open. */
export const retireSingleton = (type: string) => run<{ retired: number }>('retire-singleton', type);

/** Makes the tenant of a module with workspaces (`dld` unless named) and an editor of it alone, and retires what an earlier run left there; answers the editor's address. */
export const arrangeWorkspace = (slug = 'dld') => run<{ email: string }>('arrange-workspace', slug);

/** A tenant's row of stage 6's switches (`shared_releases`, `asset_undo`) of the „Hjálp“ dialog's form (`help_request`), of a set time to leave the site (`scheduled_withdrawal`) or to be published at (`scheduled_publishing`), of the weekly link check (`link_check`), of „Deila forskoðun“ (`shared_preview`), of „Svona birtist færslan“ (`share_card`), or of the photo request (`photo_request`), on or off. */
export const setSwitch = (slug: string, feature: 'shared_releases' | 'asset_undo' | 'help_request' | 'scheduled_withdrawal' | 'scheduled_publishing' | 'link_check' | 'shared_preview' | 'share_card' | 'photo_request', on: boolean) => run<Record<string, boolean>>('set-switch', `${slug}:${feature}:${on ? 'on' : 'off'}`);

/** What the weekly link check has found in a tenant, in place of what it had: nothing is fetched, and the sweep doesn't run under the e2e. */
export const arrangeLinks = (slug: string, links: { address: string; state: 'broken' | 'uncertain' | 'repaired'; entries: string[]; days: number }[]) => run<{ arranged: number }>('arrange-links', JSON.stringify({ slug, links }));

/** Removes a tenant's record of requests for help, so that a spec starts within the limits (five an hour for an editor). */
export const clearHelpRequests = (slug: string) => run<{ cleared: number }>('clear-help-requests', slug);

/** Removes a tenant's photo requests and what waits in them, so that a spec starts with none of the ten a tenant may have. */
export const clearPhotoRequests = (slug: string) => run<{ cleared: number }>('clear-photo-requests', slug);

/** Stage 6's pictures: the workspace tenant's site and both switches, on or off (e2e/look). */
export const lookStage6 = (on: boolean) => run<{ on: boolean }>('look-stage6', on ? 'on' : 'off');

/** A file's change waiting since six minutes ago, for the badge of a change not seen on the site in time. */
export const ageFileChange = (assetId: string) => run<{ aged: true }>('age-file-change', assetId);
/** Increment 8: a demo type nobody has changed or confirmed for 300 days, and what demo has asked to have published. */
export const ageReview = (type: string) => run<{ aged: number }>('age-review', type);
export const demoWrites = () => run<{ requests: number; releases: number }>('demo-writes');
export const lookPeople = (what: { events: string[]; waiting: string[]; trash: string } | 'off') => run<{ on: boolean }>('look-people', what === 'off' ? 'off' : JSON.stringify(what));

/** Stage 7's pictures: a week's history on four projects and a diary (e2e/look); `off` takes its releases away. */
export const lookHistory = (what: { entries: Record<'clean' | 'dirty' | 'refused' | 'waiting', string>; others: string[]; assets: string[]; me: string } | 'off') =>
  run<{ on: boolean }>('look-history', typeof what === 'string' ? what : JSON.stringify(what));

/** The pictures of notes and of who has an entry open: on this project, after `lookHistory`, whose other editor it is about (e2e/look). */
export const lookNotes = (what: { entry: string; me: string }) => run<{ noted: true }>('look-notes', JSON.stringify(what));

/** Takes SELECT on api.publication_status from editors on the local database, so the read really fails. */
export const revokeStatusRead = () => run<{ revoked: true }>('revoke-status-read');

/** Gives it back. */
export const grantStatusRead = () => run<{ granted: true }>('grant-status-read');

/** How many verified and unverified factors the admin has. */
export const adminFactors = () => run<{ verified: number; unverified: number }>('factors');

/** A throwaway account with an email change requested: Auth has mailed both addresses (M5-03). */
export const arrangeEmailChange = () => run<{ id: string; oldAddress: string; newAddress: string }>('arrange-email-change');

/** The address Auth holds for an account. */
export const addressOf = (id: string) => run<{ email: string }>('address-of', id);

/** How many sessions Auth holds for the account (auth.sessions). */
export const sessionCount = async (id: string) => (await run<{ sessions: number }>('session-count', id)).sessions;

/** Removes a throwaway account, and its platform admin row if it has one. */
export const removeUser = (id: string) => run<{ removed: true }>('remove-user', id);

/**
 * A one-time token hash of a password-reset link for a fixed persona (PW-03). The confirm page
 * refuses magic links, so its tests get their links here; following one leads to the set-password
 * page and changes no password.
 */
export const recoveryTokenHash = (persona: E2ePersona) => run<{ tokenHash: string }>('recovery-link', persona);

/** A throwaway account invited by Auth, whose invitation mail is in Mailpit (PW-03). */
export const inviteAccount = () => run<{ id: string; email: string }>('invite-account');

/** A throwaway account with the personas' fixture password, for a reset (PW-03). */
export const arrangeAccount = () => run<{ id: string; email: string }>('arrange-account');

/**
 * Clears demo's invitations and what the limit of ten emails a day counts, so a rerun on the same
 * stack isn't refused, and deletes the accounts the invitations made (`invited-…@test.local`).
 */
export const resetInvitations = () => run<{ reset: true }>('reset-invitations');

/** Makes an invitation of demo expired, as seven days would. */
export const expireInvitation = (email: string) => run<{ expired: number }>('expire-invitation', email);

/** A throwaway editor of demo, with no name yet unless given one; it signs in with the personas' password. */
export const arrangeDemoAccount = (name?: string) => run<{ id: string; email: string }>('arrange-demo-account', name);

/**
 * A throwaway platform admin with the personas' fixture password and a verified TOTP factor, whose
 * base32 `secret` gives its codes (support/totp.ts), for a reset (PW-03).
 */
export const arrangeTotpAdmin = () => run<{ id: string; email: string; secret: string }>('arrange-totp-admin');

/** Earlier publications of a demo entry: by a named editor, Litljómi, one without a name and a deleted account, newest first. */
export const arrangePublishers = (entryId: string) => run<{ ids: string[] }>('arrange-publishers', entryId);

/** Records that an entry's latest publish was refused because its draft changed after „Birta“ (`superseded`). */
export const supersedePublish = (entryId: string) => run<{ superseded: true }>('supersede-publish', entryId);

/** The switch `send_again` for the demo tenant alone, on the local stack („Reyna aftur“, stage 6). */
export const setSendAgain = (on: boolean) => run<{ on: boolean }>('send-again', on ? 'on' : 'off');

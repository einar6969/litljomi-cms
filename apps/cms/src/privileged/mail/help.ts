import 'server-only';
import { resolveEntryKey } from '@/editor/server/entry-ref';
import { HELP_TEXT_MAX, type HelpResult } from '@/lib/help-request';
import { publicOrigin } from '@/lib/public-origin';
import type { SupabaseClient } from '@/lib/supabase/types';
import { editorOf } from '../editors/editors';
import { claimHelpRequest, claimMail, mailCanBeSent, sendEditorMail, type MailDeps } from './editor-mail';
import { helpReceiptMail, helpRequestMail, type HelpContext } from './help-mail';

/**
 * A request for help from the „Hjálp“ dialog (SV-01; decision 113, point 3; architecture §4.5): one mail
 * to Litljómi that can be answered, and a receipt to the editor. An editor reaches it only through this
 * code, as the invitations (privileged/editors):
 *
 *   1. the session is verified with Supabase Auth and the tenant resolved from its slug with the editor's
 *      own session, and it must be active (`editorOf`, the editors' own check);
 *   2. the context is the server's reading: the entry is looked up under the editor's session, so RLS
 *      decides, and the path counts only when it is one of this tenant's;
 *   3. only then is the secret-key client created, and the database claims the request: it checks the
 *      membership again, the switch `help_request` and the limits.
 *
 * The text goes into the mail and is stored nowhere: when the mail fails the answer says so, and the form
 * keeps the text. Nothing here logs the text, an address or the path.
 */
export type HelpDeps = {
  /** The visitor's client: the publishable key and their session. */
  editor: SupabaseClient;
  /** Creates the secret-key client, called only after the checks pass. */
  admin: () => SupabaseClient;
  /** Runs the receipt after the answer; by default before it. */
  later?: (task: () => Promise<void>) => void;
} & Partial<Pick<MailDeps, 'now' | 'send' | 'config' | 'raise'>>;

export type HelpInput = { text: string; path: unknown; width: unknown; height: unknown; userAgent: string | null };

/** The editor's words as they are mailed: line ends made one kind, other control characters out, trimmed. */
export function helpText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .trim();
}

// A path of the CMS's own as the browser writes it: segments of URL-safe characters, and no query.
const PATH = /^(\/[A-Za-z0-9._~%-]+)+$/;
const PATH_MAX = 500;
// Content type names (packages/schema: lower-case kebab), as the read routes check them.
const TYPE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Whether a segment of a path is a plain name once decoded: no `.` or `..`, no slash, control character or second encoding. */
function plainSegment(segment: string): boolean {
  try {
    const name = decodeURIComponent(segment);
    return name !== '.' && name !== '..' && !/[/\\%\u0000-\u001F\u007F]/.test(name);
  } catch {
    return false;
  }
}

/**
 * The path, when it is a page of this tenant's editor: `/t/<slug>` or under it. Anything else is no page.
 * It becomes a link in the mail to Litljómi, and an address is resolved when it is opened (`%2e%2e` climbs
 * as `..` does), so it counts only when it stays as it is once resolved.
 */
export function tenantPath(slug: string, path: unknown): string | null {
  if (typeof path !== 'string' || path.length > PATH_MAX || !PATH.test(path)) return null;
  if (!path.slice(1).split('/').every(plainSegment) || new URL(path, 'https://cms.invalid').pathname !== path) return null;
  const base = `/t/${slug}`;
  return path === base || path.startsWith(`${base}/`) ? path : null;
}

const size = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 100_000 ? value : null);

/** A header's value as one short printable line. */
const oneLine = (value: string | null, max: number): string | null => {
  const clean = (value ?? '').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  return clean === '' ? null : clean;
};

/**
 * The entry a page's path names, if any: `/t/<slug>/<type>/<key>`, read with the editor's own session
 * and within the tenant, so one they cannot see, or that is another tenant's, is no entry. A failure of
 * the read is no entry either: the request still goes.
 */
async function entryOf(editor: SupabaseClient, tenantId: string, path: string): Promise<HelpContext['entry']> {
  const [, , , type, key] = path.split('/');
  if (!type || !key || type.length > 100 || !TYPE.test(type)) return null;
  try {
    const id = await resolveEntryKey(editor, tenantId, type, decodeURIComponent(key));
    if (id === null) return null;
    const { data, error } = await editor.from('entry_list').select('id, type').eq('tenant_id', tenantId).eq('id', id).maybeSingle();
    if (error || !data) return null;
    const row = data as { id: string; type: string };
    return { id: row.id, type: row.type };
  } catch {
    return null;
  }
}

export async function requestHelp(deps: HelpDeps, slug: string, input: HelpInput): Promise<HelpResult> {
  const text = helpText(input.text);
  if (text === '' || text.length > HELP_TEXT_MAX) return { ok: false, code: 'invalid' };
  const actor = await editorOf(deps, slug);
  if (typeof actor === 'string') return { ok: false, code: actor };
  // Before anything is claimed: a deployment that cannot send must not use up the editor's limit.
  if (!mailCanBeSent(deps.config)) {
    console.error('[editor-mail] no request for help was sent: the CMS_ALERT_SMTP_* settings are missing or incomplete');
    return { ok: false, code: 'send_failed' };
  }
  const now = deps.now ?? Date.now;
  const path = tenantPath(slug, input.path);
  const origin = publicOrigin();
  const width = size(input.width);
  const height = size(input.height);
  const context: HelpContext = {
    tenantName: actor.tenantName,
    tenantSlug: slug,
    page: path === null ? null : origin === null ? path : new URL(path, origin).href,
    entry: path === null ? null : await entryOf(deps.editor, actor.tenantId, path),
    browser: oneLine(input.userAgent, 300),
    window: width === null || height === null ? null : { width, height },
    at: new Date(now()),
  };

  const admin = deps.admin();
  const claimed = await claimHelpRequest(admin, actor.tenantId, actor.userId);
  if (claimed.result === 'rate_limited') return { ok: false, code: 'rate_limited' };
  if (claimed.result === 'feature_off') return { ok: false, code: 'off' };
  if (claimed.result !== 'claimed') return { ok: false, code: 'error' };

  const mail: MailDeps = { db: admin, now, send: deps.send, config: deps.config, raise: deps.raise };
  if ((await sendEditorMail(mail, claimed.claim, (account) => helpRequestMail(text, context, account))) !== 'sent') return { ok: false, code: 'send_failed' };

  // The receipt. The request has arrived whatever becomes of it: its failure never changes the answer,
  // and the sweep tries it again (due.ts).
  const receipt = async () => {
    try {
      const claim = await claimMail(mail, 'help_receipt', claimed.requestId);
      if (claim !== null) await sendEditorMail(mail, claim, () => helpReceiptMail(claim.tenantName));
    } catch (error) {
      console.error('[editor-mail] the receipt of a request for help was not sent:', error instanceof Error ? error.name : 'unknown error');
    }
  };
  if (deps.later) deps.later(receipt);
  else await receipt();
  return { ok: true };
}

import 'server-only';
import { createTransport } from 'nodemailer';
import type { SupabaseClient } from '../../lib/supabase/types';
import { callRpc } from './rpc';

/**
 * Alert emails to the platform admin (spec §8.4: "by email from M3"; plan M3-04).
 *
 * Every alert is still logged and recorded in the audit log (alerts.ts); the email is extra, and is
 * sent once per incident, however often the alert is raised: the database claims the incident
 * (api.worker_claim_alert_email) and only the first claim sends. An incident is the event's group
 * and the ids it is about (incidentOf), so a request re-claimed while its failure cannot be stored,
 * or a release failed by the sweep and then refused at its finish, sends one email.
 *
 * The email holds event names, ids, codes and counts only (composeAlertEmail's allowlist): never a
 * secret, an error message (which can quote data) or content.
 *
 * Transport: SMTP, configured by environment. Hosted: SendGrid (decision 50.5). Locally and in the
 * tests: the local stack's Mailpit, through the same code. With no CMS_ALERT_SMTP_HOST no email is
 * sent (the alert is still logged and audited).
 */

/** The SMTP settings and addresses, from the environment. */
export type AlertEmailConfig = {
  host: string;
  port: number;
  /** Implicit TLS (port 465). */
  secure: boolean;
  /** STARTTLS required: always, except to a loopback host (Mailpit). */
  requireTLS: boolean;
  auth: { user: string; pass: string } | null;
  from: string;
  to: string[];
};

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/**
 * Reads the alert email settings: CMS_ALERT_SMTP_HOST, CMS_ALERT_SMTP_PORT (default 587),
 * CMS_ALERT_SMTP_USER and CMS_ALERT_SMTP_PASSWORD (both or neither; the password is SECRET),
 * CMS_ALERT_EMAIL_FROM and CMS_ALERT_EMAIL_TO (comma-separated). Null when no host is set (email
 * off). Throws when a host is set but the rest is incomplete or invalid, so a half-configured
 * deployment is reported in the log rather than silently sending nothing.
 */
export function alertEmailConfig(env: Record<string, string | undefined> = process.env): AlertEmailConfig | null {
  const host = env.CMS_ALERT_SMTP_HOST?.trim();
  if (!host) return null;
  const portText = env.CMS_ALERT_SMTP_PORT?.trim() || '587';
  const port = Number(portText);
  if (!/^\d{1,5}$/.test(portText) || port < 1 || port > 65535) throw new Error('CMS_ALERT_SMTP_PORT must be a port number');
  const user = env.CMS_ALERT_SMTP_USER?.trim() ?? '';
  const pass = env.CMS_ALERT_SMTP_PASSWORD ?? '';
  if ((user === '') !== (pass === '')) throw new Error('CMS_ALERT_SMTP_USER and CMS_ALERT_SMTP_PASSWORD must be set together');
  const from = env.CMS_ALERT_EMAIL_FROM?.trim() ?? '';
  if (from === '') throw new Error('CMS_ALERT_EMAIL_FROM is not set');
  const to = (env.CMS_ALERT_EMAIL_TO ?? '')
    .split(',')
    .map((a) => a.trim())
    .filter((a) => a !== '');
  if (to.length === 0) throw new Error('CMS_ALERT_EMAIL_TO is not set');
  const secure = port === 465;
  return { host, port, secure, requireTLS: !secure && !LOOPBACK.has(host.toLowerCase()), auth: user ? { user, pass } : null, from, to };
}

/**
 * Events that are one incident with another event: a release the sweep failed as stale
 * (`release.stale_failed`) is the same failed build as its worker's refused finish
 * (`release.finish_refused`) and as `release.failed`.
 */
const INCIDENT_GROUP: Record<string, string> = {
  'release.stale_failed': 'release.failed',
  'release.finish_refused': 'release.failed',
};

/** The details naming what an alert is about, in key order. */
const INCIDENT_IDS = ['requestId', 'releaseId', 'siteId'] as const;

const idPart = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value.toLowerCase().replace(/[^a-z0-9_.-]/g, '-').slice(0, 64) : null;

/**
 * Events keyed by details of their own instead of ids: a sweep step's failure by the step and the
 * hour it failed in (`bucket`), so a step that keeps failing is emailed once an hour, and a
 * different step separately; a mail to an editor that could not be sent by its record's id (`mailId`).
 * A missing part is left out of the key, never invented.
 */
const INCIDENT_KEYS: Record<string, readonly string[]> = {
  'worker.step_failed': ['step', 'bucket'],
  // A mail to an editor that was given up on (privileged/mail/editor-mail.ts): one email per such mail.
  'editor_mail.failed': ['mailId'],
};

/**
 * Events keyed by the site and its outage when the alert names one (`outage`: the newest release the site
 * confirmed, or `never`): a release deleted without a site at its deadline (Einar, 2026-12-21: one email
 * per site and outage; retention.ts). Without it they are keyed by their ids, as any other.
 */
const OUTAGE_KEYED = new Set(['release.expired_unsettled']);

/**
 * The incident key of an alert: its event group and the request, release and site it is about
 * (`release.failed:<release id>`, `delivery.retries_exhausted:<release id>:<site id>`), or the
 * event's own keys (INCIDENT_KEYS: `worker.step_failed:<step>:<hour>`; OUTAGE_KEYED:
 * `release.expired_unsettled:<site id>:<outage>`). An alert naming none of them
 * is keyed by its tenant, or by the event alone for a platform alert. At most 200 characters of
 * [a-z0-9_.:-], as api.worker_claim_alert_email requires.
 */
export function incidentOf(event: string, details: Record<string, unknown>): string {
  const group = INCIDENT_GROUP[event] ?? event;
  const [site, outage] = [idPart(details.siteId), idPart(details.outage)];
  if (OUTAGE_KEYED.has(group) && site !== null && outage !== null) return [group, site, outage].join(':').slice(0, 200);
  let ids = (INCIDENT_KEYS[group] ?? INCIDENT_IDS).map((k) => idPart(details[k])).filter((v): v is string => v !== null);
  if (ids.length === 0) {
    const tenant = idPart(details.tenantId);
    ids = tenant ? [tenant] : [];
  }
  return [group, ...ids].join(':').slice(0, 200);
}

/** The details an email may show, in this order: ids, codes, counts and flags only. */
const EMAIL_FIELDS = [
  'tenantId',
  'releaseId',
  'number',
  'requestId',
  'entryId',
  'siteId',
  'mailId',
  'kind',
  'action',
  'code',
  'step',
  'status',
  'attempts',
  'stored',
  'pointerWritten',
  'createdAt',
  'maxAgeSeconds',
] as const;

/** Lists an alert carries (omitted entries, fallback entries, assets): only their length is shown. */
const COUNTED_FIELDS = ['omitted', 'fallback', 'assets', 'assetIds'] as const;

/** A scalar shown in an email: a number, a boolean or a short single-line string; otherwise null. */
function shown(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'string' && value !== '') return value.replace(/[^\x20-\x7e]/g, '?').slice(0, 120);
  return null;
}

/**
 * `html`: beside the text, for a mail to a client's editor (privileged/editors/mail.ts); an alert has none.
 * `replyTo`: where an answer goes, for a request for help (privileged/mail/help.ts); otherwise the sender.
 */
export type AlertEmail = { subject: string; text: string; html?: string; replyTo?: string };

/**
 * The email of an alert: the event, the tenant, the release and the reason, and the other
 * allowlisted details. Nothing outside EMAIL_FIELDS is shown (an error `message` can quote data), and
 * lists are shown as counts.
 */
export function composeAlertEmail(event: string, details: Record<string, unknown>, at: Date): AlertEmail {
  const tenant = shown(details.tenantId);
  const code = shown(details.code);
  const step = shown(details.step);
  const release = shown(details.number);
  const lines = [
    `Alert: ${event}`,
    `Tenant: ${tenant ?? '(platform)'}`,
    ...(release !== null || details.releaseId !== undefined
      ? [`Release: ${release ?? '?'} (${shown(details.releaseId) ?? 'no id'})`]
      : []),
    `Reason: ${code ? `${code}${step ? ` at step ${step}` : ''}` : event}`,
    `Time: ${at.toISOString()}`,
    '',
  ];
  for (const field of EMAIL_FIELDS) {
    const value = shown(details[field]);
    if (value !== null) lines.push(`${field}: ${value}`);
  }
  for (const field of COUNTED_FIELDS) {
    const value = details[field];
    if (Array.isArray(value)) lines.push(`${field}: ${value.length}`);
  }
  lines.push(
    '',
    `The full alert is in the audit log (system.alert.${event}) and the server log ([cms-alert]).`,
    'This alert is emailed once per incident; repeats of it are recorded there only.',
  );
  const subject = `[Litljómi CMS] ${event}${tenant ? ` (tenant ${tenant})` : ''}`;
  return { subject, text: lines.join('\n') + '\n' };
}

/** Sends one email; the default sends it over SMTP with nodemailer. */
export type SendEmail = (config: AlertEmailConfig, email: AlertEmail) => Promise<void>;

/**
 * How long each part of a sending may wait. Connecting, the greeting and STARTTLS count together against
 * the first; the socket's is silence, and starts again at each reply. Their sum is what the mail step's
 * margin is held above (mail/due.ts), not a bound on a sending: a server that is slow at every reply
 * can take longer.
 */
export const SMTP_TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 } as const;

export const sendSmtp: SendEmail = async (config, email) => {
  const transport = createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.requireTLS,
    ...(config.auth ? { auth: config.auth } : {}),
    ...SMTP_TIMEOUTS,
  });
  try {
    await transport.sendMail({
      from: config.from,
      to: config.to,
      subject: email.subject,
      text: email.text,
      ...(email.html === undefined ? {} : { html: email.html }),
      ...(email.replyTo === undefined ? {} : { replyTo: email.replyTo }),
    });
  } finally {
    transport.close();
  }
};

export type AlertEmailOptions = {
  config?: AlertEmailConfig | null;
  send?: SendEmail;
  now?: () => Date;
};

/** What emailAlert did: sent, not sent because the incident was already claimed, or email is off. */
export type AlertEmailResult = 'sent' | 'duplicate' | 'not_configured';

/**
 * Emails an alert to the platform admin, once per incident: claims the incident in the database
 * and sends only when this call made the first claim. Throws when the configuration is invalid,
 * the claim fails (nothing is sent: a failed claim cannot tell a first from a repeat) or the send
 * fails (the incident stays claimed, so the email is not retried; the alert is in the log and the
 * audit log). The caller (alert) logs the error.
 */
export async function emailAlert(
  db: SupabaseClient,
  event: string,
  details: Record<string, unknown>,
  options: AlertEmailOptions = {},
): Promise<AlertEmailResult> {
  const config = options.config === undefined ? alertEmailConfig() : options.config;
  if (config === null) return 'not_configured';
  const tenantId = typeof details.tenantId === 'string' ? details.tenantId : null;
  const claimed = await callRpc<boolean>(db, 'worker_claim_alert_email', {
    p_tenant_id: tenantId,
    p_event: event,
    p_incident: incidentOf(event, details),
  });
  if (claimed !== true) return 'duplicate';
  await (options.send ?? sendSmtp)(config, composeAlertEmail(event, details, (options.now ?? (() => new Date()))()));
  return 'sent';
}

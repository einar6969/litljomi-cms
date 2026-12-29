import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'smol-toml';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const configPath = join(repoRoot, 'supabase', 'config.toml');
const config: Record<string, unknown> = parse(readFileSync(configPath, 'utf8'));

/** Schemas the Data API must never expose (spec §4.2; `public` per decision 17). */
const NEVER_EXPOSED = ['public', 'cms', 'private'];

/** The value at a dotted path such as `auth.email.enable_signup`; throws if any part is missing. */
function setting(path: string): unknown {
  let node: unknown = config;
  for (const key of path.split('.')) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, key)) {
      throw new Error(`supabase/config.toml: missing ${path}`);
    }
    node = Reflect.get(node, key);
  }
  return node;
}

describe('supabase/config.toml security settings', () => {
  it.each([
    ['auth.enable_signup', false, 'self-registration off'],
    ['auth.email.enable_signup', true, 'email provider on (decision 17)'],
    ['auth.email.enable_confirmations', true, 'confirmations required (decision 19)'],
    ['auth.email.double_confirm_changes', true, 'both addresses confirm an email change (decision 19)'],
    ['auth.email.secure_password_change', true, 'a password change needs a recent sign-in (decision 21, spec §4.4)'],
    ['auth.minimum_password_length', 10, 'a longer minimum for new passwords (spec §4.4, decision 113.8)'],
    ['auth.password_requirements', '', 'no character requirements (spec §4.4, decisions 72 and 113.8)'],
    ['auth.email.otp_expiry', 86400, 'an emailed link is valid 24 hours, so an invitation survives until it is read (Einar, 2026-11-17; hosted: Email OTP Expiration)'],
    [
      'auth.email.otp_length',
      10,
      "every emailed code, and every token-hash link built from one, is 10 digits, the longest Auth allows (spec §4.4, decision 72.3)",
    ],
    ['auth.mfa.totp.enroll_enabled', true, 'TOTP enrolment'],
    ['auth.mfa.totp.verify_enabled', true, 'TOTP verification'],
    ['auth.hook.custom_access_token.enabled', true, 'sign-in hook on (spec §4.4, PW-01)'],
    [
      'auth.hook.custom_access_token.uri',
      'pg-functions://postgres/private/sign_in_access_token',
      'sign-in hook function: password, otp, totp and refresh only (spec §4.4, PW-01)',
    ],
  ])('%s is %j (%s)', (path, expected, reason) => {
    expect(setting(path), `${path}: ${reason}`).toBe(expected);
  });

  // The check against known leaked passwords is a setting of the hosted project (spec §4.4,
  // decision 113.8). The local Auth has no setting for it in config.toml and leaves it off, so it
  // can't be tried here; any [auth] key that names it is a change to review.
  it('has no setting that turns on the leaked-password check', () => {
    expect(readFileSync(configPath, 'utf8')).not.toMatch(/^\s*[a-z_]*(hibp|leaked|pwned)[a-z_]*\s*=/im);
  });

  // Auth enforces the minimum; the CMS only says it, under the field and when Auth refuses a
  // shorter password. The number the editor reads is the one the local Auth is set to.
  it('the minimum password length is the one the editor is told', () => {
    const copy = readFileSync(join(repoRoot, 'apps', 'cms', 'src', 'i18n', 'is.ts'), 'utf8');
    const told = /^export const PASSWORD_MIN_LENGTH = (\d+);$/m.exec(copy);
    expect(told, 'apps/cms/src/i18n/is.ts: PASSWORD_MIN_LENGTH').not.toBeNull();
    expect(setting('auth.minimum_password_length')).toBe(Number(told![1]));
  });

  // The hook the URI names is the one the migrations create, and the one it replaced is dropped, so
  // a reset database has exactly the function Auth calls (spec §4.5 "Auth hook grant").
  it('the hook function is created by a migration, and the passwordless hook it replaced is dropped', () => {
    const dir = join(repoRoot, 'supabase', 'migrations');
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => readFileSync(join(dir, f), 'utf8'))
      .join('\n');
    expect(sql).toMatch(/create function private\.sign_in_access_token\(event jsonb\)/);
    expect(sql).toMatch(/grant execute on function private\.sign_in_access_token\(jsonb\) to supabase_auth_admin;/);
    expect(sql).toMatch(/drop function private\.passwordless_access_token\(jsonb\);/);
  });

  // Local only (decision 37.4): magic links land on the local CMS (`next start -p 3100`), and the
  // e2e runs' sign-ins fit under the email limit. Hosted values are in docs/environment.md.
  it.each([
    ['auth.site_url', 'http://localhost:3100'],
    ['auth.rate_limit.email_sent', 60],
  ])('%s is %j (local CMS, decision 37.4)', (path, expected) => {
    expect(setting(path)).toBe(expected);
  });

  it('auth.additional_redirect_urls is exactly the local CMS sign-in landing, /auth/confirm (decisions 37.4, 41.1)', () => {
    expect(setting('auth.additional_redirect_urls')).toEqual(['http://localhost:3100/auth/confirm']);
  });

  // Two tests on purpose: the exact-value test below fails on any change (adding a schema is a
  // reviewed decision), while this one names the security reason when the change exposes a schema
  // that must never be exposed or empties the list.
  it('[api] schemas is a non-empty list (empty falls back to public) that exposes none of public, cms, private', () => {
    const schemas = setting('api.schemas');
    expect(schemas, 'api.schemas must be a list').toBeInstanceOf(Array);
    expect(schemas).not.toHaveLength(0);
    for (const forbidden of NEVER_EXPOSED) {
      expect(schemas, `api.schemas must not expose ${forbidden}`).not.toContain(forbidden);
    }
  });

  it('[api] schemas is exactly ["api"] (decision 16)', () => {
    expect(setting('api.schemas')).toEqual(['api']);
  });

  // Spec §4.4: Icelandic, Litljómi-branded templates for the email flows v1 uses. The Supabase CLI
  // reads `content_path` from the project root (its own scaffold's form, `./supabase/templates/…`).
  // Invitations and both addresses' email-change links go to the CMS's own /auth/confirm page
  // with the token hash, which verifies it on the server only when the editor presses its button,
  // so the link works in any browser (decision 41.1) and a mail scanner opening it confirms nothing
  // (M5 finding 9); `{{ .SiteURL }}` is the Auth Site URL, the CMS host. Password resets do the same
  // (PW-03). The magic-link and sign-up confirmation mails have no link at all: they name the CMS
  // address in their text (decisions 72.1, 72.3).
  const INVITE_LINK = '{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite';
  const RECOVERY_LINK = '{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery';
  const EMAIL_CHANGE_LINK = '{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email_change';
  // Einar, 2026-11-17: a mail with a button also writes its link out under it ("Virkar hnappurinn
  // ekki?"), for a reader whose mail program shows no button. It is the same link a second time,
  // as an anchor whose text is the link itself. For the invitation and the reset, `linkUse` below
  // holds the mail to exactly those two uses: the button's `href`, and that one whole anchor.
  describe.each([
    ['magic_link', ['{{ .SiteURL }}'], []],
    ['confirmation', ['{{ .SiteURL }}'], []],
    ['invite', [INVITE_LINK], [INVITE_LINK, INVITE_LINK]],
    ['recovery', [RECOVERY_LINK], [RECOVERY_LINK, RECOVERY_LINK]],
    ['email_change', [EMAIL_CHANGE_LINK, '{{ .Email }}', '{{ .NewEmail }}'], [EMAIL_CHANGE_LINK, EMAIL_CHANGE_LINK]],
    ['reauthentication', ['{{ .Token }}'], []],
  ])('[auth.email.template.%s]', (name, variables, links) => {
    const contentPath = `./supabase/templates/${name}.html`;
    const file = join(repoRoot, contentPath);

    it('has an Icelandic subject and its template file', () => {
      expect(setting(`auth.email.template.${name}.content_path`)).toBe(contentPath);
      const subject = setting(`auth.email.template.${name}.subject`);
      expect(typeof subject === 'string' && subject.trim().length > 0, 'a subject').toBe(true);
      expect(existsSync(file), `${contentPath} exists`).toBe(true);
    });

    it('is Icelandic, Litljómi-branded, and uses the Auth variables it needs', () => {
      const html = readFileSync(file, 'utf8');
      expect(html).toContain('<html lang="is">');
      expect(html).toContain('Litljómi');
      for (const variable of variables) expect(html, `${name} uses ${variable}`).toContain(variable);
    });

    it('loads nothing external and has exactly its one link (no images, fonts or tracking)', () => {
      const html = readFileSync(file, 'utf8');
      expect(html).not.toMatch(/https?:\/\/|\/\/[a-z0-9]|<img|<link|<script|<iframe|@import|url\(|\bsrc\s*=|srcset|background\s*=/i);
      const hrefs = [...html.matchAll(/href\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
      expect(hrefs).toEqual(links);
    });

    // S32: production sends these mails through SendGrid, whose click tracking would rewrite each
    // link into a ct.sendgrid.net redirect. SendGrid's per-link opt-out is the attribute
    // `clicktracking="off"`, written before `href` as SendGrid documents it.
    it('turns SendGrid click tracking off on every link (S32)', () => {
      const html = readFileSync(file, 'utf8');
      const anchors = [...html.matchAll(/<a\b[^>]*>/gi)].map((m) => m[0]);
      expect(anchors, `${name}.html has one <a> per link`).toHaveLength(links.length);
      expect(anchors.map((a) => /^<a clicktracking="off" href="([^"]*)"/.exec(a)?.[1])).toEqual(links);
    });
  });

  // `{{ .ConfirmationURL }}` is Auth's own GET /verify, which a mail scanner's open would use up.
  it.each(['magic_link', 'confirmation', 'invite', 'recovery', 'email_change'])('[auth.email.template.%s] has no link Auth consumes on GET', (name) => {
    expect(readFileSync(join(repoRoot, `supabase/templates/${name}.html`), 'utf8')).not.toContain('.ConfirmationURL');
  });

  // Decisions 72.1 and 72.3 (spec §4.4): Auth sends the magic-link mail for magic-link and code
  // sign-in requests, and the confirmation mail when anyone asks it to resend a pending invitee's
  // sign-up confirmation. Every link Auth verifies by token hash counts as `otp`, which the sign-in
  // hook allows, so these mails are what stop magic-link and code sign-in. An allowlist, not a list
  // of forbidden variables: Go templates reach every value in other ways too (`{{ . }}`,
  // `{{ index . "Token" }}`, `{{ printf "%s" .TokenHash }}`).
  const SIGNS_NO_ONE_IN = ['magic_link', 'confirmation'];
  const ALLOWED_ACTION = '{{ .SiteURL }}';

  /** Every template action in `html` other than exactly `{{ .SiteURL }}`, unterminated ones included. */
  function actionsBeyondSiteUrl(html: string): string[] {
    const rest = html.split(ALLOWED_ACTION).join('');
    return [...rest.matchAll(/\{\{(?:(?!\}\})[\s\S])*(?:\}\}|$)/g)].map((m) => m[0]);
  }

  it.each([
    ['{{ . }}'],
    ['{{ index . "Token" }}'],
    ['{{ .ConfirmationURL }}'],
    ['{{ .Token }}'],
    ['{{ .TokenHash }}'],
    ['{{.Token}}'],
    ['{{- .TokenHash -}}'],
    ['{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}'],
    ['{{ .SiteURL | printf "%s" }}'],
    ['{{ printf "%s" .TokenHash }}'],
    ['{{ with .Token }}x{{ end }}'],
    ['{{/* a comment */}}'],
    ['{{ .Token'],
  ])('the allowlist check rejects %s', (action) => {
    expect(actionsBeyondSiteUrl(`<p>Sign in at {{ .SiteURL }}. ${action}</p>`)).not.toEqual([]);
  });

  it('the allowlist check accepts text whose only actions are {{ .SiteURL }}', () => {
    expect(actionsBeyondSiteUrl('<p>{{ .SiteURL }} and again {{ .SiteURL }}; a lone } or { is text.</p>')).toEqual([]);
  });

  it.each(SIGNS_NO_ONE_IN)('[auth.email.template.%s] has no template action other than {{ .SiteURL }}', (name) => {
    const html = readFileSync(join(repoRoot, `supabase/templates/${name}.html`), 'utf8');
    expect(actionsBeyondSiteUrl(html), `${name}.html may use only ${ALLOWED_ACTION}`).toEqual([]);
  });

  // Decision 42.2 (Q3), kept by decisions 72.1 and 72.3: no one-time code in these mails.
  it.each(SIGNS_NO_ONE_IN)('[auth.email.template.%s] has no one-time code', (name) => {
    const html = readFileSync(join(repoRoot, `supabase/templates/${name}.html`), 'utf8');
    // "kóð" is the stem of kóði (code) in every form; a later wording that needs the word for
    // something else must narrow this check, not drop it.
    expect(html).not.toMatch(/kóð/i);
  });

  // Decision 72.3: the confirmation mail is the sign-in mail's twin, with its subject, heading and
  // the text Einar approved in decision 72.2.
  it.each(SIGNS_NO_ONE_IN)('[auth.email.template.%s] has the approved sign-in subject, heading and text (decision 72.2)', (name) => {
    expect(setting(`auth.email.template.${name}.subject`)).toBe('Innskráning í Litljómi vefstjórn');
    const html = readFileSync(join(repoRoot, `supabase/templates/${name}.html`), 'utf8');
    expect(html).toMatch(/<h1 [^>]*>Innskráning í Litljómi vefstjórn<\/h1>/);
    expect(html).toContain('Innskráning í Litljómi vefstjórn er með netfangi og lykilorði á {{ .SiteURL }}.');
    expect(html).toContain('Ef þú baðst ekki um innskráningu geturðu hunsað þennan póst.');
  });

  // PW-03: the invitation and reset mails sign in only through their one confirm-page link, which
  // the confirm page verifies by POST. Besides that link's own `{{ .SiteURL }}` and `{{ .TokenHash }}`,
  // they may use only `{{ .SiteURL }}`: no code (`{{ .Token }}`), no Auth link, nothing else.
  const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /**
   * How a mail uses its confirm-page link. `writtenOut` counts the whole written-out anchors: the
   * link as `href`, no template action in any other attribute, and the `&amp;`-escaped link as the
   * anchor's entire text. With those anchors removed, `buttons` counts the `href`s to the link that
   * are left, and `beyond` lists every template action left once those `href`s are removed too. So
   * a copy of the link anywhere else (a `title`, a comment, a hidden preheader, a third anchor, or
   * an anchor with other words as its text) is counted or listed, never passed over.
   */
  function linkUse(html: string, link: string): { writtenOut: number; buttons: number; beyond: string[] } {
    const shown = link.replace('&', '&amp;');
    const anchor = new RegExp(`<a clicktracking="off" href="${escapeRegExp(link)}"(?:(?!\\{\\{)[^>])*>${escapeRegExp(shown)}</a>`, 'g');
    const writtenOut = html.match(anchor)?.length ?? 0;
    const parts = html.replace(anchor, '').split(`href="${link}"`);
    return { writtenOut, buttons: parts.length - 1, beyond: actionsBeyondSiteUrl(parts.join('')) };
  }
  const ONE_BUTTON_ONE_WRITTEN_OUT = { writtenOut: 1, buttons: 1, beyond: [] };

  it.each([
    ['invite', INVITE_LINK],
    ['recovery', RECOVERY_LINK],
  ])('[auth.email.template.%s] has no template action beyond its confirm-page link, on the button and written out once', (name, link) => {
    const html = readFileSync(join(repoRoot, `supabase/templates/${name}.html`), 'utf8');
    expect(linkUse(html, link), `${name}.html may use only its link (the button and one written-out anchor) and ${ALLOWED_ACTION}`).toEqual(ONE_BUTTON_ONE_WRITTEN_OUT);
  });

  // The check itself: a mail shaped like the templates passes, and a further copy of the link is caught
  // wherever it hides.
  describe('the link check', () => {
    const shown = INVITE_LINK.replace('&', '&amp;');
    const button = `<a clicktracking="off" href="${INVITE_LINK}" style="display:inline-block;">Samþykkja boð</a>`;
    const written = `<a clicktracking="off" href="${INVITE_LINK}" class="ink" style="color:#1a1916;">${shown}</a>`;
    const mail = (...parts: string[]) => `<p>Open {{ .SiteURL }}.</p>${parts.join('<br>')}`;

    it('accepts the button and one written-out anchor', () => {
      expect(linkUse(mail(button, written), INVITE_LINK)).toEqual(ONE_BUTTON_ONE_WRITTEN_OUT);
    });

    it.each([
      ['a hidden preheader holding the link', mail(`<div style="display:none">${shown}</div>`, button, written)],
      ['the link in an HTML comment', mail(`<!-- ${INVITE_LINK} -->`, button, written)],
      ['a second anchor with other words as its text and the link in its title', mail(button, `<a clicktracking="off" href="${INVITE_LINK}" title="${shown}">Opna</a>`)],
      ['a written-out anchor that also carries the link in a title', mail(button, written.replace(' class="ink"', ` title="${shown}"`))],
      ['a third anchor', mail(button, written, button)],
      ['the link written out twice', mail(button, written, written)],
      ['a written-out anchor with words beside the link', mail(button, written.replace(`>${shown}<`, `>Hlekkur: ${shown}<`))],
      ['no written-out anchor', mail(button)],
      ['no button', mail(written)],
      ['a one-time code beside the two links', mail(button, written, '{{ .Token }}')],
    ])('rejects %s', (_what, html) => {
      expect(linkUse(html, INVITE_LINK)).not.toEqual(ONE_BUTTON_ONE_WRITTEN_OUT);
    });
  });

  it.each(['invite', 'recovery'])('[auth.email.template.%s] has no one-time code', (name) => {
    const html = readFileSync(join(repoRoot, `supabase/templates/${name}.html`), 'utf8');
    expect(html).not.toMatch(/kóð/i);
  });

  // The Auth integration tests read the mails as sent and refuse any run of six digits in them
  // (a one-time code). A colour written as six digits (the editor's ink is one) would fail them, so
  // the templates' colours are checked here as well, where no stack is needed.
  it.each([...SIGNS_NO_ONE_IN, 'invite', 'recovery'])('[auth.email.template.%s] has no run of six digits, a colour included', (name) => {
    expect(readFileSync(join(repoRoot, `supabase/templates/${name}.html`), 'utf8')).not.toMatch(/\d{6,}/);
  });

  it('[auth.email.template.invite] says the editor chooses a password (PW-03)', () => {
    const html = readFileSync(join(repoRoot, 'supabase/templates/invite.html'), 'utf8');
    expect(html).toContain('lykilorð');
    expect(html).not.toContain('þarft ekkert lykilorð');
  });

  it('has no [remotes.*] block (config push would apply it to a hosted project)', () => {
    expect(Object.hasOwn(config, 'remotes'), 'supabase/config.toml must not contain [remotes.*]').toBe(false);
  });
});

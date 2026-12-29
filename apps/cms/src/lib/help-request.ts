/**
 * A request for help from the „Hjálp“ dialog (SV-01; decision 113, point 3): what the form sends, and its
 * bounds. The text is the editor's own words, plain text; the rest is context the page attaches. The
 * server reads the browser from the request itself and decides the tenant, the editor and the entry
 * (privileged/mail/help.ts); nothing here is trusted for that.
 */
export const HELP_TEXT_MAX = 2000;

export type HelpRequest = {
  text: string;
  /** The page the editor is on: the address's path, without query or fragment. */
  path: string;
  /** The window's inner size in CSS pixels. */
  width: number;
  height: number;
};

/** What the form is told. `off`: the form is not on for the tenant; `invalid`: no text, or too much. */
export type HelpResult = { ok: true } | { ok: false; code: 'auth' | 'error' | 'off' | 'invalid' | 'rate_limited' | 'send_failed' };

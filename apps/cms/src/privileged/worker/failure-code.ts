// What failed, as a short code that an alert can carry: the database's own code (`57014`,
// `PGRST202`), `http_521` for an answer that did not come from the database, `cloudflare_1001` when
// Cloudflare's error page names its own error, `network` when there was no answer, `storage_544` for
// Storage, and `unknown` for anything else.
//
// A code is built only from digits and short identifiers. It never holds a message: a message can
// quote data (S25), and a gateway's error page is a whole HTML document.

/** Longest message without a code that is kept; a longer one is a page or a body, not a message. */
const MAX_MESSAGE = 200;

/** A database or PostgREST code as given, or `unknown` for anything that does not look like one. */
export function safeCode(code: unknown): string {
  return typeof code === 'string' && /^[A-Za-z0-9_]{1,20}$/.test(code) ? code : 'unknown';
}

/** The code of an answer without a database code, from its HTTP status and body (0: no answer). */
export function transportCode(status: number | undefined, body: string): string {
  if (status === 0) return 'network';
  // Cloudflare's own errors (1001: DNS) come under several HTTP statuses; its page names the number.
  const cloudflare = /cloudflare-1xxx-errors\/error-(1\d{3})\b|\berrorCode:\s*(1\d{3})\b/.exec(body);
  if (cloudflare) return `cloudflare_${cloudflare[1] ?? cloudflare[2]}`;
  return Number.isInteger(status) ? `http_${status}` : 'unknown';
}

/** The message of an answer without a database code, or nothing when it is a page or a long body. */
export function withoutPage(message: string): string {
  return message.length > MAX_MESSAGE || message.includes('<') ? '' : message;
}

type ErrorLike = { failureCode?: unknown; __isStorageError?: unknown; status?: unknown; cause?: unknown; errors?: unknown };

/**
 * The failure code of a thrown error: its own (WorkerRpcError), Storage's status, or that of what
 * caused it. The first error speaks for several.
 */
export function failureCodeOf(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth++) {
    const e = current as ErrorLike;
    if (typeof e.failureCode === 'string') return safeCode(e.failureCode);
    if ('__isStorageError' in e) return Number.isInteger(e.status) ? `storage_${e.status as number}` : 'storage';
    current = Array.isArray(e.errors) ? e.errors[0] : e.cause;
  }
  return 'unknown';
}

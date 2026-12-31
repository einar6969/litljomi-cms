export type LinkAnswer = { status: number; body: unknown };

/**
 * A POST from the page of somebody who came by a link (architecture §7.5, §8.1). The key goes in the body, never in an
 * address. No cookie is sent: it is no session that opens a link. Status 0: no answer came.
 */
export async function postByLink(path: string, body: Record<string, unknown>): Promise<LinkAnswer> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

/** The `error` of an answer that is a refusal. */
export const errorOf = ({ body }: LinkAnswer): unknown => (body as { error?: unknown } | null)?.error;

'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import { HELP_TEXT_MAX, type HelpRequest, type HelpResult } from '@/lib/help-request';
import { requestHelpAsEditor } from '@/privileged/mail/help-route';

// A request for help from the „Hjálp“ dialog (SV-01; decision 113, point 3). The export here is an
// endpoint any signed-in user can call with any arguments. It checks their shape; who may ask, in which
// tenant and how often is decided in privileged/mail, with the visitor's own session first and then by
// the database. Raw errors never reach the browser, and nothing of the request is logged.

const tenantSlug = z.string().max(100);
// Room for line ends and spaces that are trimmed away; what is mailed is at most HELP_TEXT_MAX.
const text = z.string().min(1).max(HELP_TEXT_MAX * 2);

/** Sends the editor's request to Litljómi, with the page it was written on. */
export async function requestHelpAction(tenant: string, request: HelpRequest): Promise<HelpResult> {
  const slug = tenantSlug.safeParse(tenant);
  if (!slug.success) return { ok: false, code: 'error' };
  const words = text.safeParse(request?.text);
  if (!words.success) return { ok: false, code: 'invalid' };
  try {
    const userAgent = (await headers()).get('user-agent');
    return await requestHelpAsEditor(slug.data, { text: words.data, path: request.path, width: request.width, height: request.height, userAgent });
  } catch (error) {
    // Our own errors hold a function's name and a code, never the text or an address.
    console.error('[editor-mail] a request for help failed:', error instanceof Error ? error.name : 'unknown error');
    return { ok: false, code: 'error' };
  }
}

import type { Verdict } from '@/lib/shared-preview';
import type { SupabaseClient } from '@/lib/supabase/types';

// A shared preview as the editor sees it (architecture §7.5; 20270104100000_shared_preview.sql): the link that is
// open, and what has been answered. Neither says who made the link, and the link's key is nowhere to be read.

export type SharedLink = {
  id: string;
  question: string;
  copy: number;
  draft_version: number;
  ends_at: string;
  /** A caption, a credit, an alt text or a focal point of the draft's files is another in the library than the link shows. */
  files_changed: boolean;
};

/** The link shows something else than the draft on the screen: an older version of it, or its files as they were described then. */
export const isBehind = (link: SharedLink, version: number): boolean => link.draft_version !== version || link.files_changed;

export type PreviewAnswer = {
  id: string;
  question: string;
  /** As it was typed: it proves nothing. */
  name: string;
  verdict: Verdict;
  comment: string | null;
  /** The version of the draft that was answered. */
  draft_version: number;
  /** Its link shows another copy now, also when only a file's details made it another. */
  copy_replaced: boolean;
  /** It came by the link that is open. */
  link_open: boolean;
  answered_on: string;
  place: number;
};

/** What was answered is not what stands in the draft on the screen. Of a link that is closed only the draft's version is known. */
export const isOutdated = (answer: PreviewAnswer, link: SharedLink | null, version: number): boolean =>
  answer.draft_version !== version || answer.copy_replaced || (answer.link_open && link !== null && link.files_changed);

export type Shared = { link: SharedLink | null; answers: PreviewAnswer[] };

const LINK_COLUMNS = 'id, question, copy, draft_version, ends_at, files_changed';
const ANSWER_COLUMNS = 'id, question, name, verdict, comment, draft_version, copy_replaced, link_open, answered_on, place';
/** Twenty to a link; the newest are read. */
const ANSWERS_READ = 100;

/** Read with the editor's own session (RLS), by the page and by the browser. Throws the database's code. */
export async function loadShared(client: SupabaseClient, tenantId: string, entryId: string): Promise<Shared> {
  const [link, answers] = await Promise.all([
    client.from('shared_preview_list').select(LINK_COLUMNS).eq('tenant_id', tenantId).eq('entry_id', entryId).maybeSingle(),
    client.from('preview_answer_list').select(ANSWER_COLUMNS).eq('tenant_id', tenantId).eq('entry_id', entryId).order('place', { ascending: false }).limit(ANSWERS_READ),
  ]);
  if (link.error) throw new Error(`shared_preview_list: ${link.error.code}`);
  if (answers.error) throw new Error(`preview_answer_list: ${answers.error.code}`);
  return { link: link.data as SharedLink | null, answers: (answers.data ?? []) as PreviewAnswer[] };
}

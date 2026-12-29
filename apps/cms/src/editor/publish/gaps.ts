// What a saved draft still lacks before it can be published (WR-05), as the publish validator says
// it: the same validator the worker and the preview run (`lib/publish-validation.ts`), on the draft
// as it was saved. No I/O. The server computes it where a draft is saved and where a page reads one;
// the form shows it (`readiness.ts`).
//
// It is less than publishing checks. The validator knows nothing of a referenced entry that is not
// published or is gone, of a file that is missing, or of the entry's address; the worker checks those
// at the commit (§6.2). So an empty list here never means that a publish will succeed, and nothing
// that reads it may say so.
import type { ContentType } from '@litljomi/cms-schema';
import { validate } from '@/lib/publish-validation';

/** One thing the validator refuses: its Zod code and where it is. Never its message, nor a value (S25). */
export type Gap = { code: string; path: (string | number)[] };

/**
 * The most gaps an answer carries. They travel with every save, so they are bounded; a draft with
 * more is answered as not known, and the form then says nothing of it rather than a part of it.
 */
export const MAX_GAPS = 200;

/**
 * The gaps of `data`, a draft of `type` as a save stores it. Empty: the validator has nothing against
 * it. Null: not known (the data is nested too deep to check, there are more gaps than an answer
 * carries, or the check itself failed). It never throws: a save that has already been made must not
 * be answered as failed because of this.
 */
export function gapsOf(type: ContentType, data: unknown): Gap[] | null {
  try {
    const failure = validate(type, data);
    if (failure === null) return [];
    if (failure.code !== 'invalid_data' || !Array.isArray(failure.issues)) return null;
    const issues = failure.issues as { code?: unknown; path?: unknown }[];
    if (issues.length > MAX_GAPS) return null;
    const gaps: Gap[] = [];
    for (const issue of issues) {
      if (typeof issue.code !== 'string' || !Array.isArray(issue.path)) return null;
      // A place that is no key or position (a symbol) is in no field: the whole is then not known.
      if (!issue.path.every((step) => typeof step === 'string' || typeof step === 'number')) return null;
      gaps.push({ code: issue.code, path: issue.path as (string | number)[] });
    }
    return gaps;
  } catch {
    return null;
  }
}

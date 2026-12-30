// Neutral code: no secret, no client, no I/O, and only a type from the schema package. It was
// `privileged/worker/validate.ts`, which now re-exports it; the worker (publish) and the editor's routes
// (what a saved draft still lacks, WR-05: `editor/publish/gaps.ts`) run these same functions, so they
// cannot disagree about a draft. A preview runs the same schema through `projectEntry`, over the draft
// with its gaps stood in for (`privileged/preview/fill.ts`). What the worker does with the
// verdict (refuse the request, record the issues) stays in `privileged/`.
import type { ContentType } from '@litljomi/cms-schema';

/**
 * The publish validator's verdict on a draft's data, shared by the worker (publish) and the editor's
 * routes, so they cannot disagree about whether a draft can be published (spec §6.1).
 */
export type Failure = Record<string, unknown> | null;

/**
 * Runs a check. A RangeError (the validator's or a projection's recursion overflowing the stack on
 * very deep nesting; Task 14 security r1) is a failed validation, not a crash.
 */
export function depthGuarded(check: () => Failure): Failure {
  try {
    return check();
  } catch (error) {
    if (error instanceof RangeError) return { code: 'too_deep' };
    throw error;
  }
}

/** Strict validation (the publish validator). Null when the data is valid. */
export function validate(type: ContentType, data: unknown): Failure {
  return depthGuarded(() => {
    const parsed = type.publishValidator().safeParse(data);
    return parsed.success ? null : { code: 'invalid_data', issues: issuesOf(parsed.error.issues) };
  });
}

/** Zod issues as stored on the request: code, path and message only (JSON-safe). */
export function issuesOf(issues: ReadonlyArray<{ code: string; path: ReadonlyArray<PropertyKey>; message: string }>) {
  return issues.map((i) => ({
    code: i.code,
    path: i.path.map((p) => (typeof p === 'symbol' ? String(p) : p)),
    message: i.message,
  }));
}

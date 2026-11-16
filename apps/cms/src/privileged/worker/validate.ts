import type { ContentType } from '@litljomi/cms-schema';

/**
 * The publish validator's verdict on a draft's data, shared by the worker (publish) and the
 * preview token route (and, through `projectEntry`, the preview endpoint), so they cannot
 * disagree about whether a draft is valid (spec §6.1, §7.5).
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

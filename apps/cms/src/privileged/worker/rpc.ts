import type { SupabaseClient } from '../../lib/supabase/types';
import { safeCode, transportCode, withoutPage } from './failure-code';

/**
 * An error of a call to an `api` function. `code` and `dbMessage` are the database's own (SQLSTATE and
 * message, decision 3), and `code` is empty when the answer did not come from the database.
 * `failureCode` says what failed in every case (failure-code.ts): it is for alerts, never for a
 * decision about the request.
 */
export class WorkerRpcError extends Error {
  readonly fn: string;
  readonly code: string;
  readonly dbMessage: string;
  readonly failureCode: string;
  constructor(fn: string, code: string, message: string, failureCode: string = safeCode(code)) {
    super(code ? `${fn}: ${code} ${message}` : `${fn}: ${failureCode} ${message}`.trimEnd());
    this.name = 'WorkerRpcError';
    this.fn = fn;
    this.code = code;
    this.dbMessage = message;
    this.failureCode = failureCode;
  }
}

/**
 * Calls an `api` function and returns its result; an error is thrown as WorkerRpcError. An error the
 * database answered with keeps its code and message. One without a code came from something in
 * between (a gateway's page, a failed connection): it gets a failure code, and a page is never kept.
 */
export async function callRpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error, status } = await db.rpc(fn, args);
  if (error) {
    if (error.code) throw new WorkerRpcError(fn, error.code, error.message ?? '');
    // Not the database's: the body may be anything, also JSON whose message isn't a string.
    const body: unknown = error.message;
    const text = typeof body === 'string' ? body : '';
    throw new WorkerRpcError(fn, '', withoutPage(text), transportCode(status, text));
  }
  return data as T;
}

/** A decision-3 error (`raise exception '<code>' using errcode = 'P0001'`) with one of the given codes. */
export function isApiError(error: unknown, ...codes: string[]): error is WorkerRpcError {
  return error instanceof WorkerRpcError && error.code === 'P0001' && codes.includes(error.dbMessage);
}

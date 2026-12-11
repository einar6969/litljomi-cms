// What a failure is called in an alert, and that a database error stays exactly as it was. callRpc runs
// against the real Supabase client with a fake fetch, so the client's own handling of a page is in it.
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { failureCodeOf, safeCode } from '../failure-code';
import { callRpc, isApiError, WorkerRpcError } from '../rpc';

/** The parts of Cloudflare's pages of 2026-12-10 and 2026-12-11 that matter, with filler around them. */
const page = (body: string) => `<!doctype html>\n<html lang="en-US"><head><title>x.supabase.co | Cloudflare</title></head>${'<p>filler</p>'.repeat(200)}${body}</html>`;
const DNS_PAGE = page('<script>a={properties:{errorCode: 1001 }}</script><a href="https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1001/">');
const DOWN_PAGE = page('<span class="code-label">Error code 521</span>');

const callWith = async (answer: () => Promise<Response>): Promise<WorkerRpcError> => {
  const db = createClient('https://x.supabase.test', 'sb_secret_test', { db: { schema: 'api' }, auth: { persistSession: false }, global: { fetch: answer } });
  const error = await callRpc(db as never, 'worker_fn', {}).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(WorkerRpcError);
  return error as WorkerRpcError;
};
const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const html = (status: number, body: string) => async () => new Response(body, { status, headers: { 'content-type': 'text/html' } });

describe('callRpc: an error the database answered with', () => {
  it.each([
    [500, '57014', 'canceling statement due to statement timeout'],
    [500, '40P01', 'deadlock detected'],
    [404, 'PGRST202', 'Could not find the function api.worker_fn without parameters'],
    [400, '22023', `a long message, kept whole ${'x'.repeat(500)} <b>as given</b>`],
  ])('keeps its code and message (HTTP %i, %s)', async (status, code, message) => {
    const error = await callWith(json(status, { code, message, details: null, hint: null }));
    expect(error).toMatchObject({ fn: 'worker_fn', code, dbMessage: message, failureCode: code, message: `worker_fn: ${code} ${message}` });
  });

  it('is still recognised as a decision-3 error', async () => {
    const error = await callWith(json(400, { code: 'P0001', message: 'forbidden', details: null, hint: null }));
    expect(isApiError(error, 'forbidden')).toBe(true);
    expect(isApiError(error, 'not_found')).toBe(false);
  });
});

describe('callRpc: an error that did not come from the database', () => {
  it.each([
    ["Cloudflare's DNS page", html(409, DNS_PAGE), 'cloudflare_1001'],
    ["Cloudflare's DNS page under another status", html(530, DNS_PAGE), 'cloudflare_1001'],
    ["Cloudflare's page for a server that is down", html(521, DOWN_PAGE), 'http_521'],
    ['a page under HTTP 200', html(200, DOWN_PAGE), 'http_200'],
    ['a long plain body', html(502, 'x'.repeat(5_000)), 'http_502'],
  ])('names %s by a code and keeps none of it', async (_label, answer, code) => {
    const error = await callWith(answer);
    expect(error).toMatchObject({ code: '', dbMessage: '', failureCode: code, message: `worker_fn: ${code}` });
    expect(isApiError(error, '', 'forbidden')).toBe(false);
  });

  it("keeps a gateway's short message", async () => {
    const error = await callWith(json(401, { message: 'Invalid API key' }));
    expect(error).toMatchObject({ code: '', failureCode: 'http_401', message: 'worker_fn: http_401 Invalid API key' });
  });

  it.each([
    ['an object', { message: { a: 1 } }],
    ['missing', { error: 'x' }],
  ])('is not confused by a body whose message is %s', async (_label, body) => {
    expect(await callWith(json(500, body))).toMatchObject({ code: '', dbMessage: '', failureCode: 'http_500', message: 'worker_fn: http_500' });
  });

  it('names a connection that failed', async () => {
    const error = await callWith(async () => Promise.reject(new TypeError('fetch failed')));
    expect(error).toMatchObject({ code: '', failureCode: 'network', message: 'worker_fn: network TypeError: fetch failed' });
  });
});

describe('failureCodeOf', () => {
  const storageError = (status?: number) => Object.assign(new Error('x'), { __isStorageError: true, status });
  it.each([
    ['a database error', new WorkerRpcError('f', '57014', 'm'), '57014'],
    ['one wrapped in another', new Error('outer', { cause: new WorkerRpcError('f', '57014', 'm') }), '57014'],
    ['the first of several', new AggregateError([new WorkerRpcError('f', '40P01', 'm'), new Error('b')]), '40P01'],
    ['Storage, with a status', new Error('remove', { cause: storageError(544) }), 'storage_544'],
    ['Storage, without one', storageError(), 'storage'],
    ['an ordinary error', new Error('Leynileg frétt'), 'unknown'],
    ['something that is not an error', 'Leynileg frétt', 'unknown'],
    ['nothing', undefined, 'unknown'],
  ])('names %s', (_label, error, code) => {
    expect(failureCodeOf(error)).toBe(code);
  });

  it('ends on an error that causes itself', () => {
    const error = new Error('loop');
    error.cause = error;
    expect(failureCodeOf(error)).toBe('unknown');
  });

  it('never lets a message through as a code', () => {
    for (const code of ['Leynileg frétt', 'a'.repeat(21), '<b>', 'x\r\nBcc: a', '', null, 503]) expect(safeCode(code)).toBe('unknown');
  });
});

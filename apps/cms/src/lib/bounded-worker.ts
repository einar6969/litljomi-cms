import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

// Reading an untrusted file (a PDF) in a worker thread of its own, which is ended when it takes too
// long or too much memory: lib/public-pdf.ts (the first reading) and lib/pdf-text.ts (the text layer).

/** Thrown when a bounded reading runs out of time or memory, ends without an answer, or finds too many pages. */
export class PdfOverBudget extends Error {}

/**
 * A package's file, as a file URL, for a worker thread's `import()`. Looked for under `node_modules` in
 * the working directory and each folder above it, as a package folder or in pnpm's store, where
 * Vercel's file trace puts it.
 */
export function resolvePackageFile(name: string, file: string): string {
  const entry = join(...name.split('/'), ...file.split('/'));
  const stored = `${name.replace('/', '+')}@`;
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    const direct = join(dir, 'node_modules', entry);
    if (existsSync(direct)) return pathToFileURL(realpathSync(direct)).href;
    const store = join(dir, 'node_modules', '.pnpm');
    if (existsSync(store)) {
      for (const folder of readdirSync(store)) {
        if (!folder.startsWith(stored)) continue;
        const found = join(store, folder, 'node_modules', entry);
        if (existsSync(found)) return pathToFileURL(found).href;
      }
    }
    if (dirname(dir) === dir) break;
  }
  throw new Error(`${name} not found`);
}

/**
 * Runs `code` (CommonJS, with `workerData`) in a worker thread and answers its first message. The
 * thread is ended after `ms`, or once the process holds `bytes` more memory, and has a heap limit of its
 * own; then this throws `PdfOverBudget`, as it does when the thread ends without a message.
 */
export function inBoundedWorker<T>(code: string, workerData: unknown, limit: { ms: number; bytes: number }): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(code, { eval: true, workerData, resourceLimits: { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 64 } });
    // The process's resident memory: a worker's buffers count in it (not in this thread's figures).
    const baseline = process.memoryUsage.rss();
    const done = () => {
      clearTimeout(timer);
      clearInterval(watch);
    };
    const stop = (why: string) => {
      done();
      void worker.terminate();
      reject(new PdfOverBudget(why));
    };
    const timer = setTimeout(() => stop('time'), limit.ms);
    const watch = setInterval(() => {
      if (process.memoryUsage.rss() - baseline > limit.bytes) stop('memory');
    }, 20);
    worker.once('message', (message: T) => {
      done();
      void worker.terminate();
      resolve(message);
    });
    worker.once('error', (error) => {
      done();
      reject(error);
    });
    worker.once('exit', () => {
      done();
      reject(new PdfOverBudget('exit'));
    });
  });
}

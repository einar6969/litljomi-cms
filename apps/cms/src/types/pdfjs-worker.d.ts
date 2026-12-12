// pdfjs's worker module, imported for its side effect only (lib/public-pdf.ts): it sets
// globalThis.pdfjsWorker, which pdfjs uses to read in this thread.
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs';

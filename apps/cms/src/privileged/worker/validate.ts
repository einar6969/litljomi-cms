// The publish validator's verdict, and its issues as a request stores them, live in neutral code
// (`lib/publish-validation.ts`) since Phase V, increment 3: they hold no secret, no client and no
// I/O, and the editor's routes run the same validator to say what a draft still lacks (WR-05). The
// worker and the preview token route import them from here as before, so nothing of theirs changed:
// these are the same functions, not copies.
export { depthGuarded, issuesOf, validate, type Failure } from '@/lib/publish-validation';

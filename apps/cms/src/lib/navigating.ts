// When this browser tab last started to go to another page inside the CMS, as Next.js says it
// (src/instrumentation-client.ts). Read by what must not disturb a navigation on its way (editor/new-entry.ts).
let last = 0;
export const noteNavigation = (): void => {
  last = Date.now();
};
export const lastNavigation = (): number => last;

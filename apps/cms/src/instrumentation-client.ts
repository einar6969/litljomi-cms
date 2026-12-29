import { noteNavigation } from './lib/navigating';

/** Called by Next.js as it starts to go to another page (its file convention `instrumentation-client`). Nothing is measured or sent. */
export function onRouterTransitionStart(): void {
  noteNavigation();
}

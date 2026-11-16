import { M } from './springs.js';

// state.js: what the Lab panel and the scenes share. Scenario switches, hooks a scene exposes to the
// panel (for example "the site confirms"), and a change signal so the panel can redraw.

export const S = {
  scn: {
    slow: false, // slow network: every request takes seconds and says so where it was touched
    saveFail: false, // the next saves fail ("Ekki vistað")
    pubFail: false, // the next publish fails
    hold: false, // a publish waits at "Bíður eftir vefnum" until "Site confirms"
  },
  waiting: false, // a publish is waiting for the site
  hooks: {}, // per-scene actions the panel can call
  sharedTitle: null, // the entry whose title travels between the list and the editor
  listState: {}, // per type: { q, status } so the list is as it was left
};

const fns = new Set();
export const onState = (fn) => (fns.add(fn), () => fns.delete(fn));
export const emitState = () => fns.forEach((fn) => fn(S));

/** A pretend network round trip. Scaled with the lab's speed like everything else, so slow motion
 *  slows the whole sequence, not only its animations. */
export const net = (fast, slow) => new Promise((r) => setTimeout(r, (S.scn.slow ? slow : fast) * M.slow));

// springs.js: the lab's motion core.
//
// A damped-spring solver turns stiffness and damping into CSS `linear()` easings and durations, so
// springs are plain tokens at run time (no animation library). The rest of the file is the motion
// state the Lab panel drives (speed, reduced motion, current vs proposed) and small WAAPI helpers:
// anim(), FLIP, the glider and the height spring, all moving transform, opacity and clip-path only.

/* ------------------------------------------------------------------ the springs (DIRECTION.md) */

// `arrive` is 520 / 33, not the table's 520 / 26: solved exactly, 520 / 26 overshoots by about 11 %,
// which breaks principle 2 (4 % at most). 33 keeps the stiffness and lands at 3.7 %. The Efniviður
// page shows both, measured.
export const SPRINGS = {
  snap: { stiffness: 700, damping: 46, use: 'press release, toggles, small glider hops' },
  glide: { stiffness: 380, damping: 36, use: 'panels, drawer, the glider, page content' },
  arrive: { stiffness: 520, damping: 33, specDamping: 26, use: 'dialogs, menus, toasts, check marks, badges' },
};

export const EXIT = 'cubic-bezier(.4, 0, 1, 1)';
export const EXIT_MS = 140;

/** Position of a unit step response at time t (seconds), starting at rest. */
export function springAt(k, c, m, t) {
  const w0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  }
  if (zeta === 1) return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  const s = Math.sqrt(zeta * zeta - 1);
  const r1 = -w0 * (zeta - s);
  const r2 = -w0 * (zeta + s);
  return 1 + (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r1 - r2);
}

/**
 * Solve a spring: its `linear()` easing, its duration (to within 0.1 % of rest, so the curve ends
 * without a visible snap), the perceptual settle time (within 2 %), and the measured overshoot.
 */
export function solve({ stiffness: k, damping: c, mass: m = 1 }) {
  let last = 0;
  let perceptual = 0;
  let peak = 0;
  for (let i = 0; i <= 3000; i++) {
    const t = i / 1000;
    const x = springAt(k, c, m, t);
    if (x > peak) peak = x;
    const off = Math.abs(1 - x);
    if (off > 0.001) last = t;
    if (off > 0.02) perceptual = t;
  }
  const duration = Math.round((last + 0.001) * 1000);
  const n = Math.max(24, Math.min(72, Math.round(duration / 6)));
  const points = [];
  for (let i = 0; i <= n; i++) {
    points.push(i === n ? 1 : +springAt(k, c, m, ((i / n) * duration) / 1000).toFixed(4));
  }
  return {
    linear: `linear(${points.join(', ')})`,
    duration,
    settle: Math.round(perceptual * 1000),
    overshoot: Math.max(0, peak - 1),
    zeta: c / (2 * Math.sqrt(k * m)),
    points,
  };
}

const LINEAR_OK = typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0, 0.5, 1)');

// Where linear() is missing (Safari before 17.2, older Firefox), a cubic-bezier stands in.
const FALLBACK = {
  snap: 'cubic-bezier(.25, 1, .4, 1)',
  glide: 'cubic-bezier(.22, 1, .36, 1)',
  arrive: 'cubic-bezier(.3, 1.35, .6, 1)',
};

export const SOLVED = {};
for (const [name, s] of Object.entries(SPRINGS)) {
  const r = solve(s);
  SOLVED[name] = { ...r, easing: LINEAR_OK ? r.linear : FALLBACK[name] };
}
export const SUPPORT = {
  linear: LINEAR_OK,
  viewTransitions: typeof document !== 'undefined' && 'startViewTransition' in document,
  startingStyle: typeof CSS !== 'undefined' && CSS.supports('selector(:popover-open)') && CSS.supports('transition-behavior', 'allow-discrete'),
  popover: typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype,
};

/* ------------------------------------------------------------------------- the motion state */

const osReduce = matchMedia('(prefers-reduced-motion: reduce)');

export const M = {
  speed: 1,
  reduced: osReduce.matches,
  osReduced: osReduce.matches,
  mode: 'new',
  /** 1 at 1×, 2 at 0.5×, 5 at 0.2×. Every duration is multiplied by it. */
  get slow() {
    return 1 / this.speed;
  },
  get isNew() {
    return this.mode === 'new';
  },
  /** The proposed motion in full: movement, springs, light. */
  get rich() {
    return this.mode === 'new' && !this.reduced;
  },
};

const listeners = new Set();
export function onMotionChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit() {
  for (const fn of listeners) fn(M);
}

export function installTokens(root = document.documentElement) {
  for (const [name, s] of Object.entries(SOLVED)) {
    root.style.setProperty(`--spring-${name}`, s.easing);
    root.style.setProperty(`--dur-${name}`, `${s.duration}ms`);
  }
  root.style.setProperty('--exit', EXIT);
  apply(root);
  osReduce.addEventListener('change', (e) => {
    M.osReduced = e.matches;
    M.reduced = e.matches;
    apply(root);
    emit();
  });
}

function apply(root = document.documentElement) {
  root.style.setProperty('--slow', String(M.slow));
  root.dataset.motion = M.reduced ? 'reduced' : 'full';
  root.dataset.mode = M.mode;
}

export function setSpeed(v) {
  M.speed = v;
  apply();
  emit();
}
export function setReduced(v) {
  M.reduced = v;
  apply();
  emit();
}
export function setMode(v) {
  M.mode = v;
  apply();
  emit();
}

/* ------------------------------------------------------------------------------ WAAPI helpers */

export const ms = (n) => n * M.slow;
export const springMs = (name) => SOLVED[name].duration * M.slow;

/**
 * Animate on a spring (or the exit curve). Durations and delays are scaled by the lab's speed.
 * `spring: 'exit'` uses the fast exit curve; `duration` with a spring time-scales its curve.
 */
export function anim(el, keyframes, { spring = 'glide', duration, delay = 0, easing, fill = 'none', id, composite } = {}) {
  if (!el) return null;
  let d;
  let e;
  if (spring === 'exit') {
    d = duration ?? EXIT_MS;
    e = easing ?? EXIT;
  } else if (spring === 'ease') {
    d = duration ?? 200;
    e = easing ?? 'cubic-bezier(.2, .7, .2, 1)';
  } else if (spring === 'linear') {
    d = duration ?? 1000;
    e = 'linear';
  } else {
    d = duration ?? SOLVED[spring].duration;
    e = easing ?? SOLVED[spring].easing;
  }
  const a = el.animate(keyframes, { duration: d * M.slow, delay: delay * M.slow, easing: e, fill, composite });
  if (id) a.id = id;
  return a;
}

export const finished = (a) => (a ? a.finished.catch(() => {}) : Promise.resolve());
export const wait = (t) => new Promise((r) => setTimeout(r, t * M.slow));
export const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

function cancelOwn(el, id) {
  for (const a of el.getAnimations()) if (a.id === id) a.cancel();
}

/* ---------------------------------------------------------------------------------------- FLIP */

/** First: where each element is now, mid-animation included. */
export function measure(els) {
  const map = new Map();
  for (const el of els) if (el && el.isConnected) map.set(el, el.getBoundingClientRect());
  return map;
}

/** Last and Invert and Play: each measured element moves from where it was to where it is. */
export function flip(first, { spring = 'glide', stagger = 0, scale = false, cap = 8 } = {}) {
  if (!M.rich) return [];
  const els = [...first.keys()].filter((el) => el.isConnected);
  for (const el of els) cancelOwn(el, 'flip');
  const lasts = els.map((el) => el.getBoundingClientRect());
  const out = [];
  els.forEach((el, i) => {
    const f = first.get(el);
    const l = lasts[i];
    if (!l.width && !l.height) return;
    const dx = f.left - l.left;
    const dy = f.top - l.top;
    const sx = scale && l.width ? f.width / l.width : 1;
    const sy = scale && l.height ? f.height / l.height : 1;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
    out.push(
      anim(
        el,
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: '0 0' },
          { transform: 'none', transformOrigin: '0 0' },
        ],
        { spring, delay: Math.min(i, cap) * stagger, id: 'flip' },
      ),
    );
  });
  return out;
}

/* ------------------------------------------------------------------------------- the glider */

/**
 * One travelling "you are here". The glider is laid out once at its new place and size, then moves
 * there from wherever it was (FLIP), so it never jumps and never animates layout.
 */
export function placeGlider(glider, target, { spring = 'glide', instant = false } = {}) {
  if (!glider) return;
  if (!target) {
    glider.style.opacity = '0';
    return;
  }
  const parent = glider.offsetParent || glider.parentElement;
  const had = glider.dataset.placed === '1' && glider.style.opacity !== '0';
  const first = had ? glider.getBoundingClientRect() : null;
  cancelOwn(glider, 'glide');
  let x;
  let y;
  let w;
  let h;
  if (target.offsetParent === parent) {
    // Layout values: right even while the container itself is scaling in.
    x = target.offsetLeft;
    y = target.offsetTop;
    w = target.offsetWidth;
    h = target.offsetHeight;
  } else {
    const pr = parent.getBoundingClientRect();
    const tr = target.getBoundingClientRect();
    x = tr.left - pr.left - parent.clientLeft + parent.scrollLeft;
    y = tr.top - pr.top - parent.clientTop + parent.scrollTop;
    w = tr.width;
    h = tr.height;
  }
  glider.style.width = `${w}px`;
  glider.style.height = `${h}px`;
  glider.style.transform = `translate(${x}px, ${y}px)`;
  glider.style.opacity = '1';
  glider.dataset.placed = '1';
  if (!first || instant || !M.rich) return;
  const last = glider.getBoundingClientRect();
  const dx = first.left - last.left;
  const dy = first.top - last.top;
  const sx = first.width / last.width;
  const sy = first.height / last.height;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
  anim(
    glider,
    [
      { transform: `translate(${x + dx}px, ${y + dy}px) scale(${sx}, ${sy})` },
      { transform: `translate(${x}px, ${y}px) scale(1, 1)` },
    ],
    { spring, id: 'glide' },
  );
}

/* --------------------------------------------------------------------- the height spring */

/**
 * A block appearing or leaving inside a column: the block itself is revealed with clip-path, the
 * elements after it travel (FLIP), and a host card's bottom edge glides with a clip and a stand-in
 * edge. Height is never animated; layout changes once.
 */
export async function revealBlock(el, { show = true, movers = [], host = null, radius = 10 } = {}) {
  if (!el) return;
  if (!M.rich) {
    if (show) {
      el.hidden = false;
      if (M.isNew) anim(el, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 160 });
    } else {
      el.hidden = true;
    }
    return;
  }
  if (show) {
    const first = measure(movers);
    const h0 = host ? host.getBoundingClientRect().height : 0;
    el.hidden = false;
    const h1 = host ? host.getBoundingClientRect().height : 0;
    for (const m of movers) m.style.zIndex = '1';
    const moves = flip(first, { spring: 'glide' });
    anim(
      el,
      [
        { clipPath: 'inset(0 0 100% 0)', opacity: 0, transform: 'translateY(-4px)' },
        { clipPath: 'inset(0 0 0 0)', opacity: 1, transform: 'none' },
      ],
      { spring: 'glide' },
    );
    if (host && h1 > h0) growHost(host, h0, h1, radius);
    await Promise.all(moves.map(finished));
    for (const m of movers) m.style.zIndex = '';
  } else {
    const out = anim(el, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-3px)' }], { spring: 'exit', fill: 'forwards' });
    await finished(out);
    const first = measure(movers);
    const h0 = host ? host.getBoundingClientRect().height : 0;
    el.hidden = true;
    out?.cancel();
    const h1 = host ? host.getBoundingClientRect().height : 0;
    flip(first, { spring: 'glide' });
    if (host && h1 < h0) shrinkHost(host, h0, h1, radius);
  }
}

/** A card that just grew: it is clipped to its old height and opens to the new one. */
export function growHost(host, h0, h1, radius = 10) {
  if (!M.rich || h1 <= h0) return;
  const d = h1 - h0;
  const edge = standInEdge(host, radius);
  anim(host, [{ clipPath: `inset(-12px -12px ${d}px -12px round ${radius}px)` }, { clipPath: `inset(-12px -12px -12px -12px round ${radius}px)` }], {
    spring: 'glide',
    id: 'host',
  });
  const a = anim(edge, [{ transform: `translateY(${-d}px)` }, { transform: 'none' }], { spring: 'glide' });
  finished(a).then(() => edge.remove());
}

/** A card that just shrank: held at its old height, clipped down to the new one, then released. */
export function shrinkHost(host, h0, h1, radius = 10) {
  if (!M.rich || h1 >= h0) return;
  const d = h0 - h1;
  host.style.minHeight = `${h0}px`;
  const edge = standInEdge(host, radius);
  anim(edge, [{ transform: 'none' }, { transform: `translateY(${-d}px)` }], { spring: 'glide', fill: 'forwards' });
  const a = anim(host, [{ clipPath: `inset(-12px -12px -12px -12px round ${radius}px)` }, { clipPath: `inset(-12px -12px ${d}px -12px round ${radius}px)` }], {
    spring: 'glide',
    fill: 'forwards',
    id: 'host',
  });
  finished(a).then(() => {
    host.style.minHeight = '';
    a.cancel();
    edge.remove();
  });
}

/** A stand-in for a clipped card's bottom edge: its border and corners, moved with transform. */
function standInEdge(host, radius) {
  const r = host.getBoundingClientRect();
  const cs = getComputedStyle(host);
  const edge = document.createElement('div');
  edge.className = 'edge-cap';
  edge.setAttribute('aria-hidden', 'true');
  Object.assign(edge.style, {
    left: `${r.left + scrollX}px`,
    top: `${r.bottom + scrollY - radius - 1}px`,
    width: `${r.width}px`,
    height: `${radius + 1}px`,
    borderRadius: `0 0 ${radius}px ${radius}px`,
    borderColor: cs.borderBottomColor,
  });
  document.body.append(edge);
  return edge;
}

/* ------------------------------------------------------------------------- small utilities */

/** Stagger delay for the i-th item: 18 ms each, capped at 8 items. */
export const stagger = (i, step = 18, cap = 8) => Math.min(i, cap) * step;

/** A gentle sideways nudge (principle 2: structure never overshoots, so this decays, 3 swings). */
export function nudge(el) {
  if (!el) return;
  if (!M.rich) return;
  anim(
    el,
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-5px)', offset: 0.18 },
      { transform: 'translateX(4px)', offset: 0.42 },
      { transform: 'translateX(-2px)', offset: 0.66 },
      { transform: 'translateX(1px)', offset: 0.84 },
      { transform: 'translateX(0)' },
    ],
    { spring: 'ease', duration: 380, easing: 'cubic-bezier(.3, .7, .4, 1)' },
  );
}

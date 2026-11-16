// ui.js: the shared pieces. Press feedback, the morphing pill, Skýið (the save status), Ljómi, the
// segmented control and toggle, the select menu, tooltips with warm-up, toasts and dialog origin.

import { M, anim, finished, placeGlider, stagger, wait, SOLVED } from './springs.js';
import { icon, CLOUD_D, CLOUD_VIEWBOX, CLOUD_G, escapeHtml } from './data.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const visible = (el) => !!el && el.offsetParent !== null;

/* ------------------------------------------------------------------- press (principle 1) */

// Pressed state on pointerdown, not on click, and released on --spring-snap (CSS). Keyboard
// Space and Enter press too.
const PRESSABLE = '.btn, .icbtn, .seg button, .add-tile, .pcard, .tc, .sel, .labp-tab, .labp-sc button, .tog, .row a.t';

function pressTarget(el) {
  return el.matches('.row a.t') ? el.closest('.row') : el;
}

export function installPress() {
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      const el = e.target.closest(PRESSABLE);
      if (!el || el.disabled) return;
      const t = pressTarget(el);
      t.setAttribute('data-pressed', '');
      const release = () => {
        t.removeAttribute('data-pressed');
        removeEventListener('pointerup', release);
        removeEventListener('pointercancel', release);
        el.removeEventListener('pointerleave', release);
      };
      addEventListener('pointerup', release);
      addEventListener('pointercancel', release);
      el.addEventListener('pointerleave', release);
    },
    { capture: true },
  );
  document.addEventListener('keydown', (e) => {
    if (e.repeat || (e.key !== ' ' && e.key !== 'Enter')) return;
    const el = document.activeElement?.closest?.(PRESSABLE);
    if (!el || el.disabled || el.matches('input, textarea')) return;
    pressTarget(el).setAttribute('data-pressed', '');
  });
  document.addEventListener('keyup', () => {
    for (const el of document.querySelectorAll('[data-pressed]')) el.removeAttribute('data-pressed');
  });
}

/* --------------------------------------------------------------------- staggered entry */

/** Items arrive 18 ms apart, capped at 8; with reduced motion they fade; in "Núverandi", nothing. */
export function staggerIn(els, { y = 6, spring = 'glide', step = 18, cap = 8, scale = 1 } = {}) {
  if (!M.isNew) return;
  els.forEach((el, i) => {
    const from = M.reduced ? { opacity: 0 } : { opacity: 0, transform: `translateY(${y}px) scale(${scale})` };
    const to = M.reduced ? { opacity: 1 } : { opacity: 1, transform: 'none' };
    anim(el, [from, to], M.reduced ? { spring: 'ease', duration: 160, delay: stagger(i, 10, cap), fill: 'backwards' } : { spring, delay: stagger(i, step, cap), fill: 'backwards' });
  });
}

/* ---------------------------------------------------------------------- the morphing pill */

export function pillContent({ label, tone, icon: ic }) {
  const check = ic === 'check' ? `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M20 6 9 17l-5-5"/></svg>` : '';
  return `<span class="mp-c" data-tone="${tone}"><span class="dot" aria-hidden="true"></span><span class="mp-l">${escapeHtml(label)}</span>${check}</span>`;
}

export function pillHTML(state, attrs = '') {
  return `<p class="mp" data-tone="${state.tone}" data-label="${escapeHtml(state.label)}" ${attrs}><span class="mp-bgs" aria-hidden="true"><span class="mp-bg" data-tone="${state.tone}"></span></span>${pillContent(state)}</p>`;
}

/**
 * Morph a pill to a new state: its width travels (a clip on its background, from the old width to
 * the new), the old words and dot fade out as the new ones fade in, a check draws itself.
 */
export function morphPill(el, next, { instant = false } = {}) {
  if (!el) return;
  if (el.dataset.label === next.label && el.dataset.tone === next.tone) return;
  const bgs = el.querySelector('.mp-bgs');
  for (const o of el.querySelectorAll('.old')) o.remove();
  for (const a of bgs.getAnimations()) a.cancel();
  bgs.style.width = '';
  const content = el.querySelector('.mp-c');
  const bg = bgs.querySelector('.mp-bg');
  const w0 = el.getBoundingClientRect().width;
  el.dataset.label = next.label;
  el.dataset.tone = next.tone;

  if (!M.isNew || instant) {
    content.outerHTML = pillContent(next);
    bg.dataset.tone = next.tone;
    return;
  }

  const tmp = document.createElement('div');
  tmp.innerHTML = pillContent(next);
  const nc = tmp.firstElementChild;
  content.classList.add('old');
  content.setAttribute('aria-hidden', 'true');
  el.append(nc);
  const nbg = document.createElement('span');
  nbg.className = 'mp-bg';
  nbg.dataset.tone = next.tone;
  bg.classList.add('old');
  bgs.append(nbg);
  const w1 = el.getBoundingClientRect().width;

  const done = () => {
    content.remove();
    bg.remove();
    bgs.style.width = '';
  };

  if (M.reduced) {
    anim(nbg, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 180 });
    anim(nc, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 180 });
    finished(anim(content, [{ opacity: 1 }, { opacity: 0 }], { spring: 'exit', fill: 'forwards' })).then(done);
    return;
  }

  const W = Math.max(w0, w1);
  bgs.style.width = `${W}px`;
  anim(bgs, [{ clipPath: `inset(0 ${W - w0}px 0 0 round 8px)` }, { clipPath: `inset(0 ${W - w1}px 0 0 round 8px)` }], { spring: 'glide', fill: 'forwards' });
  anim(nbg, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 220 });
  anim(content, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-5px)' }], { spring: 'exit', fill: 'forwards' });
  anim(nc, [{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { spring: 'glide', delay: 40, fill: 'backwards' });
  const path = nc.querySelector('.ic path');
  if (path) anim(path, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { spring: 'glide', delay: 140, fill: 'backwards' });
  setTimeout(() => {
    done();
    for (const a of bgs.getAnimations()) a.cancel();
  }, SOLVED.glide.duration * M.slow + 60);
}

/** The small list pill (no morph needed in a list row). */
export function smallPill({ label, tone }) {
  return `<span class="pill pill-${tone}"><span class="dot" aria-hidden="true"></span>${escapeHtml(label)}</span>`;
}

/* ------------------------------------------------------------------- Skýið (save status) */

const CHECK_D = 'M192 266 L236 306 L322 222';

export function skyHTML() {
  return `<span class="sky" data-state="saved">
<svg class="sky-cloud" viewBox="${CLOUD_VIEWBOX}" aria-hidden="true">
<g class="sky-glow"><g transform="${CLOUD_G}"><path d="${CLOUD_D}"/></g></g>
<g transform="${CLOUD_G}"><path class="sky-base" d="${CLOUD_D}"/><path class="sky-draw" pathLength="1" d="${CLOUD_D}"/></g>
<path class="sky-check" pathLength="1" d="${CHECK_D}"/>
</svg><span class="sky-txt" role="status">Vistað</span></span>`;
}

const SAVE_WORDS = { saved: 'Vistað', saving: 'Vistar…', error: 'Ekki vistað' };

/** Today's production save status: an icon and the same words. */
function saveNowHTML(state) {
  const lead = state === 'saving' ? '<span class="spin" aria-hidden="true"></span>' : icon(state === 'error' ? 'alert' : 'check');
  return `<span class="save-now${state === 'error' ? ' bad' : ''}" role="status">${lead}${SAVE_WORDS[state]}</span>`;
}

/**
 * Set a save status slot. In "Nýtt" it is Skýið: saving draws the cloud's outline round; saved
 * closes the stroke and draws a check; not saved leaves it open, in amber, with "Reyna aftur".
 */
export function setSave(slot, state, { onRetry, kind } = {}) {
  if (!slot) return;
  if (!M.isNew || kind === 'now') {
    slot.innerHTML = saveNowHTML(state) + (state === 'error' ? ' <button type="button" class="btn btn-quiet btn-sm" data-retry>Reyna aftur</button>' : '');
    slot.dataset.kind = 'now';
    bindRetry(slot, onRetry);
    return;
  }
  if (slot.dataset.kind !== 'sky') {
    slot.innerHTML = skyHTML();
    slot.dataset.kind = 'sky';
  }
  const sky = slot.querySelector('.sky');
  const prev = sky.dataset.state;
  if (prev === state) return;
  const draw = sky.querySelector('.sky-draw');
  const check = sky.querySelector('.sky-check');
  for (const p of [draw, check]) for (const a of p.getAnimations()) if (!(a instanceof CSSAnimation)) a.cancel();
  let from = 0;
  if (prev === 'saving') from = parseFloat(getComputedStyle(draw).strokeDashoffset) || 0;
  sky.dataset.state = state;
  sky.querySelector('.sky-txt').textContent = SAVE_WORDS[state];
  sky.querySelector('.btn')?.remove();
  if (state === 'error') {
    sky.insertAdjacentHTML('beforeend', '<button type="button" class="btn btn-quiet btn-sm" data-retry>Reyna aftur</button>');
    bindRetry(sky, onRetry);
  }
  if (!M.rich) return;
  if (state === 'saved') {
    // The outline closes, then the check draws.
    if (prev === 'saving') anim(draw, [{ strokeDashoffset: from }, { strokeDashoffset: 0 }], { spring: 'glide', duration: 300 });
    anim(check, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { spring: 'arrive', delay: prev === 'saving' ? 200 : 0, fill: 'backwards' });
  } else if (state === 'error') {
    anim(draw, [{ strokeDasharray: '1 0', stroke: 'var(--ink-muted)' }, { strokeDasharray: '0.8 0.2', stroke: 'var(--amber)' }], { spring: 'glide' });
  } else if (state === 'saving' && prev === 'saved') {
    anim(check, [{ strokeDashoffset: 0, opacity: 1 }, { strokeDashoffset: 1, opacity: 0 }], { spring: 'exit' });
  }
}

function bindRetry(root, onRetry) {
  const b = root.querySelector('[data-retry]');
  if (b && onRetry) b.addEventListener('click', onRetry);
}

/** A glow on a cloud mark (the sidebar's or Skýið): part of Ljómi. */
export function glowCloud(layer) {
  if (!layer || !M.isNew) return;
  anim(
    layer,
    [
      { opacity: 0, offset: 0 },
      { opacity: 0.9, offset: 0.25 },
      { opacity: 0, offset: 1 },
    ],
    { spring: 'ease', duration: 1200, easing: 'ease-out' },
  );
}

/* ----------------------------------------------------------------------------- Ljómi */

/** A band of soft green light sweeps once across the host, and a glow lights its edge. */
export function ljomi(host, { onGreen = false, delay = 0, radius } = {}) {
  if (!host || !M.isNew) return Promise.resolve();
  const layer = document.createElement('span');
  layer.className = `lj${onGreen ? ' on-green' : ''}`;
  layer.setAttribute('aria-hidden', 'true');
  if (radius) layer.style.borderRadius = `${radius}px`;
  const band = document.createElement('span');
  band.className = 'lj-band';
  layer.append(band);
  const glow = document.createElement('span');
  glow.className = 'lj-glow';
  if (radius) glow.style.borderRadius = `${radius}px`;
  host.append(layer);
  if (!onGreen) host.append(glow);
  const w = host.getBoundingClientRect().width;
  const bw = w * 0.7;
  const anims = [];
  if (!M.reduced) {
    anims.push(
      anim(band, [{ transform: `translateX(${-bw}px)` }, { transform: `translateX(${w + 10}px)` }], {
        spring: 'ease',
        duration: 760,
        delay,
        easing: 'cubic-bezier(.25, .6, .3, 1)',
        fill: 'both',
      }),
    );
  }
  if (!onGreen) {
    anims.push(
      anim(
        glow,
        [
          { opacity: 0, offset: 0 },
          { opacity: 1, offset: M.reduced ? 0.08 : 0.3 },
          { opacity: 0, offset: 1 },
        ],
        { spring: 'ease', duration: 1200, delay, easing: 'ease-out', fill: 'both' },
      ),
    );
  }
  return Promise.all(anims.map(finished)).then(() => {
    layer.remove();
    glow.remove();
  });
}

/* ------------------------------------------------------------- segmented control, toggle */

/** A segmented control: a radiogroup of buttons with the glider under the chosen one. */
export function segHTML(items, value, { label = '', cls = '' } = {}) {
  return `<div class="seg ${cls}" role="radiogroup" aria-label="${escapeHtml(label)}"><span class="glider" aria-hidden="true"></span>${items
    .map(
      (it) =>
        `<button type="button" role="radio" data-v="${escapeHtml(it.value)}" aria-checked="${it.value === value}" tabindex="${it.value === value ? 0 : -1}">${escapeHtml(it.label)}${
          it.n !== undefined ? ` <span class="n">${it.n}</span>` : ''
        }</button>`,
    )
    .join('')}</div>`;
}

export function bindSeg(seg, onChange, { spring = 'snap', instant = false } = {}) {
  const buttons = () => $$('button[role=radio]', seg);
  const choose = (b, focus = false) => {
    for (const x of buttons()) {
      x.setAttribute('aria-checked', String(x === b));
      x.tabIndex = x === b ? 0 : -1;
    }
    if (focus) b.focus();
    placeGlider($('.glider', seg), b, { spring, instant });
    onChange?.(b.dataset.v, b);
  };
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button[role=radio]');
    if (b && b.getAttribute('aria-checked') !== 'true') choose(b);
  });
  seg.addEventListener('keydown', (e) => {
    const bs = buttons();
    const i = bs.indexOf(document.activeElement);
    if (i < 0) return;
    let j = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % bs.length;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + bs.length) % bs.length;
    if (e.key === 'Home') j = 0;
    if (e.key === 'End') j = bs.length - 1;
    if (j === null) return;
    e.preventDefault();
    choose(bs[j], true);
  });
  requestAnimationFrame(() => placeGlider($('.glider', seg), $('[aria-checked=true]', seg), { instant: true }));
  return {
    set(v) {
      const b = buttons().find((x) => x.dataset.v === v);
      if (b) {
        for (const x of buttons()) {
          x.setAttribute('aria-checked', String(x === b));
          x.tabIndex = x === b ? 0 : -1;
        }
        placeGlider($('.glider', seg), b, { spring, instant });
      }
    },
    replace() {
      placeGlider($('.glider', seg), $('[aria-checked=true]', seg), { instant: true });
    },
  };
}

export function togHTML(on, label, { id = '', now = false } = {}) {
  return `<button type="button" class="tog${now ? ' tog-now' : ''}" role="switch" aria-checked="${on}" ${id ? `id="${id}"` : ''} aria-label="${escapeHtml(label)}"></button>`;
}

export function bindTog(el, onChange) {
  el.addEventListener('click', () => {
    const v = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', String(v));
    onChange?.(v);
  });
}

/* ---------------------------------------------------------------------------- menu */

const menu = () => $('#menu');
let menuState = null;
let reopenGuard = false;

/**
 * The select menu grows out of its trigger: it is placed under it, its transform-origin is the
 * trigger's centre, it arrives on --spring-arrive and leaves quickly (@starting-style and
 * allow-discrete in lab.css). The glider marks the active option.
 */
export function openMenu(trigger, { options, value, onPick, label }) {
  const m = menu();
  if (reopenGuard) return;
  m.innerHTML = `<span class="glider" aria-hidden="true"></span>${options
    .map((o, i) => `<div class="opt" role="option" id="opt-${i}" data-v="${escapeHtml(o)}" aria-selected="${o === value}">${escapeHtml(o)}${icon('check')}</div>`)
    .join('')}`;
  m.setAttribute('aria-label', label || '');
  const opts = $$('.opt', m);
  let active = Math.max(0, options.indexOf(value));
  menuState = { trigger, onPick };

  const r = trigger.getBoundingClientRect();
  m.style.minWidth = `${r.width}px`;
  m.style.left = `${r.left}px`;
  const below = innerHeight - r.bottom;
  const h = Math.min(320, options.length * 40 + 12);
  if (below < h + 12 && r.top > h + 12) {
    m.style.top = 'auto';
    m.style.bottom = `${innerHeight - r.top + 6}px`;
    m.style.transformOrigin = `${Math.min(r.width / 2, 120)}px 100%`;
  } else {
    m.style.bottom = 'auto';
    m.style.top = `${r.bottom + 6}px`;
    m.style.transformOrigin = `${Math.min(r.width / 2, 120)}px 0`;
  }
  m.showPopover();
  trigger.setAttribute('aria-expanded', 'true');
  m.focus({ preventScroll: true });

  const setActive = (i, spring = 'snap') => {
    active = i;
    m.setAttribute('aria-activedescendant', opts[i].id);
    placeGlider($('.glider', m), opts[i], { spring, instant: spring === 'none' });
    opts[i].scrollIntoView({ block: 'nearest' });
  };
  setActive(active, 'none');

  const pick = (i) => {
    onPick?.(options[i]);
    close(true);
  };
  const close = (focusTrigger) => {
    if (m.matches(':popover-open')) m.hidePopover();
    if (focusTrigger) trigger.focus({ preventScroll: true });
  };

  m.onkeydown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(Math.min(opts.length - 1, active + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(Math.max(0, active - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(opts.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(active);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      close(true);
    }
  };
  m.onpointermove = (e) => {
    const o = e.target.closest('.opt');
    if (o) {
      const i = opts.indexOf(o);
      if (i !== active) setActive(i);
    }
  };
  m.onclick = (e) => {
    const o = e.target.closest('.opt');
    if (o) pick(opts.indexOf(o));
  };
}

export function installMenu() {
  const m = menu();
  m.addEventListener('toggle', (e) => {
    if (e.newState === 'closed' && menuState) {
      const { trigger } = menuState;
      trigger.setAttribute('aria-expanded', 'false');
      if (document.activeElement === m || document.activeElement === document.body) trigger.focus({ preventScroll: true });
      menuState = null;
    }
  });
  // A press on the open menu's own trigger closes it (light dismiss) and must not reopen it.
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (menuState && e.target.closest('.sel') === menuState.trigger) {
        reopenGuard = true;
        setTimeout(() => (reopenGuard = false), 300);
      }
    },
    { capture: true },
  );
}

/* --------------------------------------------------------------- tooltips with warm-up */

// The first tooltip waits 500 ms; while one was shown in the last 400 ms the next appears at once,
// without animating in. In "Núverandi" every tooltip waits and none animates.
let tipTimer = 0;
let warmUntil = 0;
let tipFor = null;

export function installTips() {
  const tip = $('#tip');
  const show = (t, instant) => {
    tipFor = t;
    tip.textContent = t.dataset.tip;
    tip.classList.toggle('warm', instant);
    if (!tip.matches(':popover-open')) tip.showPopover();
    const r = t.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    let left = r.left + r.width / 2 - w / 2;
    left = Math.max(8, Math.min(innerWidth - w - 8, left));
    const above = r.top - h - 8 > 4;
    tip.style.left = `${left}px`;
    tip.style.top = `${above ? r.top - h - 8 : r.bottom + 8}px`;
    tip.style.transformOrigin = above ? '50% 100%' : '50% 0';
  };
  const hide = () => {
    clearTimeout(tipTimer);
    if (tip.matches(':popover-open')) {
      warmUntil = performance.now() + 400;
      tip.hidePopover();
    }
    tipFor = null;
  };
  const enter = (t) => {
    if (!t || t === tipFor) return;
    clearTimeout(tipTimer);
    const warm = M.isNew && (tip.matches(':popover-open') || performance.now() < warmUntil);
    if (warm) show(t, true);
    else {
      if (tip.matches(':popover-open')) tip.hidePopover();
      tipTimer = setTimeout(() => show(t, false), 500);
    }
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const t = e.target.closest('[data-tip]');
    if (t) enter(t);
    else if (tipFor) hide();
  });
  document.addEventListener('focusin', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (t && t.matches(':focus-visible')) enter(t);
    else if (tipFor) hide();
  });
  document.addEventListener('pointerdown', hide, { capture: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tipFor) hide();
  });
  addEventListener('scroll', hide, { passive: true, capture: true });
}

/* ------------------------------------------------------------------------------ toasts */

const toastList = [];
let toastsHover = false;

export function installToasts() {
  const box = $('#toasts');
  box.addEventListener('pointerenter', () => {
    toastsHover = true;
    layoutToasts();
  });
  box.addEventListener('pointerleave', () => {
    toastsHover = false;
    layoutToasts();
  });
}

function layoutToasts() {
  let y = 0;
  toastList.forEach((t, i) => {
    const h = t.el.offsetHeight;
    if (!M.isNew) {
      t.el.style.transition = 'none';
      t.el.style.transform = `translateY(${-y}px)`;
      y += h + 8;
      t.el.style.opacity = '1';
      return;
    }
    t.el.style.transition = '';
    if (toastsHover) {
      t.el.style.transform = `translateY(${-y}px)`;
      t.el.style.opacity = '1';
      y += h + 8;
    } else {
      t.el.style.transform = `translateY(${-i * 10}px) scale(${1 - i * 0.05})`;
      t.el.style.opacity = i > 2 ? '0' : '1';
    }
    t.el.style.zIndex = String(100 - i);
  });
}

/** A toast arrives on --spring-arrive; older ones step back into a stack (hover spreads it). */
export function toast({ title, body = '', tone = 'ok', ms = 4200 }) {
  const box = $('#toasts');
  const li = document.createElement('li');
  li.className = 'toast';
  li.innerHTML = `<div class="toast-in${tone === 'bad' ? ' bad' : ''}">${icon(tone === 'bad' ? 'alert' : 'check')}<div class="tb">${escapeHtml(title)}${
    body ? `<small>${escapeHtml(body)}</small>` : ''
  }</div><button type="button" class="icbtn" aria-label="Loka">${icon('close')}</button></div>`;
  box.append(li);
  const t = { el: li, timer: 0 };
  toastList.unshift(t);
  layoutToasts();
  const inner = li.firstElementChild;
  if (M.isNew) {
    if (M.reduced) anim(inner, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 160 });
    else anim(inner, [{ opacity: 0, transform: 'translateY(26px) scale(.96)' }, { opacity: 1, transform: 'none' }], { spring: 'arrive' });
    const p = inner.querySelector('.ic path');
    if (p && tone !== 'bad' && !M.reduced) {
      p.setAttribute('pathLength', '1');
      p.style.strokeDasharray = '1';
      anim(p, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { spring: 'glide', delay: 120, fill: 'backwards' });
    }
  }
  const dismiss = async () => {
    clearTimeout(t.timer);
    const i = toastList.indexOf(t);
    if (i < 0) return;
    toastList.splice(i, 1);
    if (M.isNew) await finished(anim(inner, [{ opacity: 1 }, { opacity: 0, transform: M.reduced ? 'none' : 'translateY(10px) scale(.97)' }], { spring: 'exit', fill: 'forwards' }));
    li.remove();
    layoutToasts();
  };
  li.querySelector('button').addEventListener('click', dismiss);
  const arm = () => {
    clearTimeout(t.timer);
    t.timer = setTimeout(() => (toastsHover ? arm() : dismiss()), ms * M.slow);
  };
  arm();
  return dismiss;
}

/* ---------------------------------------------------------------------------- dialogs */

/** Open a modal from its invoker: it starts small and offset toward the control that opened it. */
export function openDialog(dlg, invoker) {
  dlg._invoker = invoker || document.activeElement;
  if (invoker && M.rich) {
    const r = invoker.getBoundingClientRect();
    const dx = (r.left + r.width / 2 - innerWidth / 2) * 0.4;
    const dy = (r.top + r.height / 2 - innerHeight / 2) * 0.4;
    dlg.style.setProperty('--ox', `${dx}px`);
    dlg.style.setProperty('--oy', `${dy}px`);
  } else {
    dlg.style.setProperty('--ox', '0px');
    dlg.style.setProperty('--oy', M.rich ? '-6px' : '0px');
  }
  dlg.showModal();
}

export function installDialogs() {
  for (const dlg of $$('dialog.dlg')) {
    dlg.addEventListener('close', () => {
      const inv = dlg._invoker;
      if (inv && inv.isConnected) inv.focus({ preventScroll: true });
    });
    // A press on the backdrop closes.
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
  }
}

export { wait };

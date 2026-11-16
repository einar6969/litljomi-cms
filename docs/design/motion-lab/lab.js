// lab.js: the shell. Hash routes, page changes through view transitions (quiet, directional), the
// sidebar with the glider, the drawer under 1024 px, the ⌘K palette and the floating Lab panel.

import { M, SUPPORT, installTokens, setSpeed, setReduced, setMode, onMotionChange, placeGlider, anim } from './springs.js';
import { PAGES, TENANT, icon, cloud, CLOUD_D, CLOUD_VIEWBOX, CLOUD_G, escapeHtml } from './data.js';
import { $, $$, installPress, installTips, installToasts, installMenu, installDialogs, openDialog, segHTML, bindSeg, togHTML, bindTog, toast } from './ui.js';
import { S, onState } from './state.js';
import * as dash from './dash.js';
import * as list from './list.js';
import * as editor from './editor.js';
import * as media from './media.js';
import * as mat from './mat.js';
import { openPalette } from './palette.js';

const app = $('#app');
const side = $('#side');
const top = $('#top');
const main = $('#main');
const labp = $('#labp');

const ORDER = ['yfirlit', 'verk', 'frettir', 'starfsfolk', 'myndasafn', 'efnividur'];

/* ------------------------------------------------------------------------------ routes */

function resolve(hash) {
  const raw = (hash || '#/').replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  let m;
  if (path === '/' || path === '') return { scene: dash, key: 'yfirlit', params: {}, depth: 0 };
  if ((m = path.match(/^\/(verk|frettir|starfsfolk)\/?$/))) return { scene: list, key: m[1], params: { type: m[1], query }, depth: 0 };
  if ((m = path.match(/^\/(verk|frettir|starfsfolk)\/([\w-]+)$/))) return { scene: editor, key: m[1], params: { type: m[1], id: m[2] }, depth: 1 };
  if (path === '/myndasafn') return { scene: media, key: 'myndasafn', params: {}, depth: 0 };
  if (path === '/efnividur') return { scene: mat, key: 'efnividur', params: {}, depth: 0 };
  return { scene: dash, key: 'yfirlit', params: {}, depth: 0 };
}

let current = null;
let modeBeforeMat = null;

function rank(r) {
  return ORDER.indexOf(r.key) * 10 + r.depth;
}

/** Change page. Through a view transition when it is supported and the proposal is on: the page
 *  moves a few px in the direction travelled and cross-fades; an opened entry's title travels
 *  from its row into the heading (and back). */
function go() {
  const r = resolve(location.hash);
  const prev = current;
  document.documentElement.dataset.dir = prev && rank(r) < rank(prev) ? 'back' : 'fwd';

  let into = null; // list → editor: the entry whose title travels
  let back = null; // editor → list: the entry whose heading returns to its row
  if (prev?.scene === list && r.scene === editor && S.sharedTitle === r.params.id) {
    const t = list.markShared(r.params.id);
    if (t) {
      t.style.viewTransitionName = 'entry-title';
      into = r.params.id;
    }
  }
  if (prev?.scene === editor && r.scene === list && prev.key === r.key) {
    const h = $('#ed-title');
    if (h) {
      h.style.viewTransitionName = 'entry-title';
      back = prev.params.id;
    }
  }
  S.sharedTitle = null;

  let ran = false;
  const update = () => {
    if (ran) return;
    ran = true;
    swap(r);
    if (into) $('#ed-title')?.style.setProperty('view-transition-name', 'entry-title');
    if (back) {
      const t = list.markShared(back);
      if (t) t.style.viewTransitionName = 'entry-title';
      else $('#ed-title') && ($('#ed-title').style.viewTransitionName = '');
    }
  };
  const clear = () => {
    for (const el of $$('[style*="view-transition-name"]')) el.style.viewTransitionName = '';
  };

  if (prev && M.isNew && SUPPORT.viewTransitions && !document.hidden) {
    const vt = document.startViewTransition(update);
    vt.finished.finally(clear);
    vt.ready.catch(clear);
    // A page that is not being painted (a hidden pane or tab) never reaches the transition's first
    // frame; the change must not wait for it.
    setTimeout(() => {
      if (ran) return;
      vt.skipTransition();
      setTimeout(update, 50);
    }, 350);
  } else {
    update();
    clear();
    if (prev && M.isNew) {
      // Fallback without view transitions: the same quiet entrance on the new page.
      const dy = document.documentElement.dataset.dir === 'back' ? -6 : 6;
      anim(main, [{ opacity: 0, transform: M.reduced ? 'none' : `translateY(${dy}px)` }, { opacity: 1, transform: 'none' }], { spring: 'glide' });
    }
  }
}

function swap(r) {
  current?.scene.unmount?.();
  // Efniviður always shows both sides, so the comparison switch rests while it is open.
  if (r.key === 'efnividur' && modeBeforeMat === null) {
    modeBeforeMat = M.mode;
    if (M.mode !== 'new') setMode('new');
  } else if (r.key !== 'efnividur' && modeBeforeMat !== null) {
    const m = modeBeforeMat;
    modeBeforeMat = null;
    if (m !== M.mode) setMode(m);
  }
  app.dataset.route = r.key;
  main.innerHTML = r.scene.render(r.params);
  const info = r.scene.topInfo(r.params);
  renderTop(info);
  document.title = `${info.name} | ${TENANT.name} Vefstjórn`;
  updateNav(r.key);
  scrollTo(0, 0);
  const focusTitle = !!S.focusTitle;
  S.focusTitle = false;
  r.scene.mount(main, { ...r.params, focusTitle });
  const prev = current;
  current = r;
  updateLabRoute();
  // Focus: back from an entry, the row you came from; otherwise the page.
  if (prev?.scene === editor && r.scene === list) {
    const t = list.markShared(prev.params.id);
    if (t) {
      t.closest('a').focus({ preventScroll: true });
      return;
    }
  }
  if (!focusTitle && prev && !main.contains(document.activeElement) && !$('#pal').open) main.focus({ preventScroll: true });
}

/** Redraw the current page in place (after "Bera saman" changes), without a transition. */
function rerender() {
  if (!current) return;
  const r = current;
  current.scene.unmount?.();
  main.innerHTML = r.scene.render(r.params);
  renderTop(r.scene.topInfo(r.params));
  r.scene.mount(main, r.params);
  updateNav(r.key, true);
  updateLabRoute();
}

/* ---------------------------------------------------------------------------- the shell */

function renderSide() {
  side.innerHTML = `<button type="button" class="icbtn side-close" id="side-close" aria-label="Loka valmynd">${icon('close', { size: 20 })}</button>
<a class="wm" href="#/" aria-label="Litljómi vefstjórn, Yfirlit"><span class="wm-mark"><svg class="wm-glow" viewBox="${CLOUD_VIEWBOX}" aria-hidden="true"><g transform="${CLOUD_G}"><path d="${CLOUD_D}"/></g></svg>${cloud()}</span><span>Litljómi</span><span class="wm-sub">vefstjórn</span></a>
<a class="ten" href="#/"><span class="tile" aria-hidden="true">${TENANT.name[0]}</span><span>${TENANT.name}<small>${TENANT.domain}</small></span></a>
<button type="button" class="side-search" id="side-search" aria-haspopup="dialog">${icon('search')}Leita<span class="kbd" aria-hidden="true">${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</span></button>
<nav aria-label="Efni vefsins"><p class="navh">Efni vefsins</p><div class="nav-w"><span class="glider" aria-hidden="true"></span><ul class="nav" id="nav">${PAGES.map(
    (p) => `<li><a href="${p.hash}" data-key="${p.key}">${icon(p.icon)}${p.label}</a></li>`,
  ).join('')}<li class="nav-lab"><p class="navh">Tilraun</p><a href="#/efnividur" data-key="efnividur">${icon('sliders')}Efniviður</a></li></ul></div></nav>
<div class="side-foot"><ul class="nav"><li><button type="button" id="help-btn" aria-haspopup="dialog">${icon('help')}Hjálp</button></li><li><button type="button" id="signout">${icon('signOut')}Skrá út</button></li></ul></div>`;
  $('#side-close').addEventListener('click', () => drawer(false));
  $('#side-search').addEventListener('click', (e) => {
    drawer(false, false);
    openPalette(e.currentTarget);
  });
  $('#help-btn').addEventListener('click', (e) => openDialog($('#help'), e.currentTarget));
  $('#signout').addEventListener('click', () => toast({ title: 'Skrá út', body: 'Óvirkt í tilrauninni.' }));
  side.addEventListener('click', (e) => {
    if (e.target.closest('#nav a, .wm, .ten')) drawer(false, false);
  });
}

function updateNav(key, instant = false) {
  const links = $$('#nav a');
  let here = null;
  for (const a of links) {
    const on = a.dataset.key === key;
    if (on) {
      a.setAttribute('aria-current', 'page');
      here = a;
    } else a.removeAttribute('aria-current');
  }
  const g = $('.nav-w .glider');
  const hidden = getComputedStyle(side).visibility === 'hidden';
  placeGlider(g, here, { spring: 'glide', instant: instant || hidden });
}

function renderTop(info) {
  const crumbs = info.crumbs
    .map((c, i) => {
      const sep = i ? '<li aria-hidden="true"><span class="sep">/</span></li>' : '';
      const body = c.href ? `<a href="${c.href}">${escapeHtml(c.label)}</a>` : `<span aria-current="page"${c.id ? ` id="${c.id}"` : ''}>${escapeHtml(c.label)}</span>`;
      return `${sep}<li>${body}</li>`;
    })
    .join('');
  top.innerHTML = `<button type="button" class="icbtn top-menu" id="menu-btn" aria-label="Valmynd" aria-expanded="false" aria-controls="side">${icon('menu', { size: 20 })}</button>
<span class="top-name" id="top-name">${escapeHtml(info.name)}</span>
<nav class="crumbs" aria-label="Brauðmolar"><ol>${crumbs}</ol></nav>
<div class="top-end">${info.saves ? '<div id="save-a"></div>' : ''}</div>`;
  $('#menu-btn').addEventListener('click', () => drawer(true));
}

/* --------------------------------------------------------------------------- the drawer */

let drawerTimer = 0;

/** Under 1024 px the sidebar is a drawer: it opens on --spring-glide and closes faster. */
function drawer(open, focusBack = true) {
  if (innerWidth >= 1024) return;
  const isOpen = app.dataset.drawer === 'open';
  if (open === isOpen) return;
  clearTimeout(drawerTimer);
  app.classList.add('drawer-anim');
  app.dataset.drawer = open ? 'open' : 'closed';
  $('#work').inert = open;
  $('#menu-btn')?.setAttribute('aria-expanded', String(open));
  if (open) {
    requestAnimationFrame(() => {
      updateNav(current?.key, true);
      $('#side-close').focus();
    });
  } else {
    drawerTimer = setTimeout(() => app.classList.remove('drawer-anim'), 400 * M.slow);
    if (focusBack) $('#menu-btn')?.focus();
  }
}

/* ---------------------------------------------------------------------------- Lab panel */

const SCN = {
  slow: { label: 'Slow network', toggle: 'slow' },
  saveFail: { label: 'Save fails', toggle: 'saveFail' },
  pubFail: { label: 'Publish fails', toggle: 'pubFail' },
  hold: { label: 'Hold for the site', toggle: 'hold' },
  replay: { label: 'Replay publish', action: 'replay' },
  confirm: { label: 'Site confirms', action: 'confirm', enabled: () => S.waiting },
  clearTitle: { label: 'Empty the title', action: 'clearTitle' },
  remote: { label: 'Another editor saves', action: 'remote' },
  dragOver: { label: 'Drag over (simulate)', action: 'dragOver' },
  upload: { label: 'Simulate upload', action: 'upload' },
};

// Collapsed until asked for; open or closed is remembered.
let labOpen = false;
try {
  labOpen = localStorage.getItem('motion-lab-open') === '1';
} catch {
  /* no storage */
}

/** From 1180 px the open panel is docked: the app makes room for it, so it covers nothing. */
function dock() {
  document.documentElement.toggleAttribute('data-labdock', labOpen && innerWidth >= 1180);
}

function renderLab() {
  labp.toggleAttribute('data-open', labOpen);
  dock();
  labp.innerHTML = `<button type="button" class="labp-tab" id="labp-tab" aria-expanded="${labOpen}" aria-controls="labp-body">${icon('sliders')}Lab</button>
<div class="labp-body" id="labp-body">
<div class="labp-h"><strong>Motion Lab</strong><span class="route" id="labp-route"></span><button type="button" class="icbtn" id="labp-close" aria-label="Collapse the Lab panel" data-tip="Collapse">${icon('close')}</button></div>
<div class="labp-sec">
<div class="labp-row"><span>Speed</span>${segHTML(
    [
      { value: '1', label: '1×' },
      { value: '0.5', label: '0.5×' },
      { value: '0.2', label: '0.2×' },
    ],
    String(M.speed),
    { label: 'Speed', cls: 'lab-speed' },
  )}</div>
<div class="labp-row"><span>Minni hreyfing</span>${togHTML(M.reduced, 'Minni hreyfing (reduced motion)', { id: 'lab-rm' })}</div>
<p class="labp-note" id="lab-os"></p>
<div class="labp-row"><span>Bera saman</span>${segHTML(
    [
      { value: 'current', label: 'Núverandi' },
      { value: 'new', label: 'Nýtt' },
    ],
    M.mode,
    { label: 'Bera saman', cls: 'lab-mode' },
  )}</div>
<p class="labp-note" id="lab-mode-note" hidden>Efniviður shows both sides, so this switch rests here.</p>
<div class="labp-row"><span>Pointer light (experimental)</span>${togHTML(document.documentElement.dataset.light === 'on', 'Pointer light on dashboard cards', { id: 'lab-light' })}</div>
</div>
<div class="labp-sec" id="labp-scn"></div>
<div class="labp-sec labp-try" id="labp-try"></div>
<div class="labp-sec"><p class="labp-note"><kbd>⌘K</kbd> or <kbd>Ctrl K</kbd> palette · <kbd>/</kbd> search a list · <kbd>Esc</kbd> closes · Ljómi lives in the editor, Efniviður in the sidebar.</p></div>
</div>`;
  const speed = bindSeg($('.lab-speed', labp), (v) => {
    setSpeed(+v);
    persist();
  });
  const mode = bindSeg($('.lab-mode', labp), (v) => {
    if (current?.key === 'efnividur') {
      mode.set(M.mode);
      return;
    }
    setMode(v);
    rerender();
    persist();
  });
  const rm = $('#lab-rm');
  bindTog(rm, (v) => {
    setReduced(v);
    persist();
  });
  bindTog($('#lab-light'), (v) => {
    document.documentElement.dataset.light = v ? 'on' : 'off';
    persist();
  });
  onMotionChange(() => {
    rm.setAttribute('aria-checked', String(M.reduced));
    mode.set(M.mode);
    osNote();
  });
  osNote();
  $('#labp-tab').addEventListener('click', () => toggleLab(true));
  $('#labp-close').addEventListener('click', () => toggleLab(false));
  labp.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && labOpen && !e.target.closest('input')) {
      e.stopPropagation();
      toggleLab(false);
    }
  });
  requestAnimationFrame(() => {
    speed.replace();
    mode.replace();
  });
}

function osNote() {
  $('#lab-os').textContent = M.osReduced ? 'Your system asks for reduced motion, so this starts on. You can switch it off to compare.' : 'Your system does not ask for reduced motion.';
}

function toggleLab(open) {
  labOpen = open;
  labp.toggleAttribute('data-open', open);
  dock();
  $('#labp-tab').setAttribute('aria-expanded', String(open));
  if (open) {
    requestAnimationFrame(() => {
      for (const s of $$('.seg', labp)) placeGlider($('.glider', s), $('[aria-checked=true]', s), { instant: true });
      $('#labp-close').focus({ preventScroll: true });
    });
  } else $('#labp-tab').focus({ preventScroll: true });
  persist();
}

function persist() {
  try {
    localStorage.setItem('motion-lab-open', labOpen ? '1' : '0');
    localStorage.setItem('motion-lab-prefs', JSON.stringify({ speed: M.speed, light: document.documentElement.dataset.light }));
  } catch {
    /* no storage */
  }
}

function updateLabRoute() {
  if (!current) return;
  $('#labp-route').textContent = location.hash || '#/';
  $('#lab-mode-note').hidden = current.key !== 'efnividur';
  const scn = current.scene.scenarios || [];
  $('#labp-scn').innerHTML = `<span class="labp-k">Scenarios</span>${
    scn.length
      ? `<div class="labp-sc">${scn
          .map((k) => {
            const s = SCN[k];
            if (s.toggle) return `<button type="button" data-scn="${k}" aria-pressed="${S.scn[s.toggle]}"><span class="d" aria-hidden="true"></span>${s.label}</button>`;
            return `<button type="button" data-act="${k}"${s.enabled && !s.enabled() ? ' disabled' : ''}>${s.label}</button>`;
          })
          .join('')}</div>`
      : '<p class="labp-note">None on this page.</p>'
  }`;
  $('#labp-try').innerHTML = `<span class="labp-k">What to try</span>${(current.scene.note || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('')}`;
}

function bindLabScenarios() {
  labp.addEventListener('click', (e) => {
    const t = e.target.closest('[data-scn]');
    if (t) {
      const k = SCN[t.dataset.scn].toggle;
      S.scn[k] = !S.scn[k];
      t.setAttribute('aria-pressed', String(S.scn[k]));
      if (k === 'hold' && !S.scn.hold && S.waiting) S.hooks.confirm?.();
      return;
    }
    const a = e.target.closest('[data-act]');
    if (a && !a.disabled) S.hooks[SCN[a.dataset.act].action]?.();
  });
  onState(() => {
    const b = $('#labp-scn [data-act="confirm"]');
    if (b) b.disabled = !S.waiting;
  });
}

/* ------------------------------------------------------------------------- help dialog */

function makeHelp() {
  const d = document.createElement('dialog');
  d.className = 'dlg help-dlg';
  d.id = 'help';
  d.setAttribute('aria-labelledby', 'help-h');
  d.innerHTML = `<div class="help-b"><h2 id="help-h">Vantar þig aðstoð?</h2><p>Ef þú þarft aðstoð við vefstjórnina eða vilt breyta einhverju sem ekki er hægt að breyta hér, geturðu sent mér tölvupóst.</p></div>
<div class="picker-foot"><button type="button" class="btn btn-line" id="help-copy">Afrita netfang</button><button type="button" class="btn btn-ink" id="help-close">Loka</button></div>`;
  document.body.append(d);
  $('#help-close', d).addEventListener('click', () => d.close());
  $('#help-copy', d).addEventListener('click', () => {
    d.close();
    toast({ title: 'Netfang afritað' });
  });
}

/* ------------------------------------------------------------------------------- start */

function restorePrefs() {
  try {
    const p = JSON.parse(localStorage.getItem('motion-lab-prefs') || 'null');
    if (p?.speed) M.speed = p.speed;
    if (p?.light) document.documentElement.dataset.light = p.light;
  } catch {
    /* no storage */
  }
}

restorePrefs();
installTokens();
makeHelp();
installPress();
installTips();
installToasts();
installMenu();
installDialogs();
renderSide();
renderLab();
bindLabScenarios();

addEventListener('hashchange', go);
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPalette(null);
  }
  if (e.key === 'Escape' && app.dataset.drawer === 'open') drawer(false);
});
$('#scrim').addEventListener('click', () => drawer(false));
addEventListener('resize', () => {
  if (innerWidth >= 1024 && app.dataset.drawer === 'open') {
    app.classList.remove('drawer-anim');
    app.dataset.drawer = 'closed';
    $('#work').inert = false;
  }
  updateNav(current?.key, true);
  dock();
});

go();
document.fonts?.ready.then(() => updateNav(current?.key, true));
// The glider re-measures (without moving) when the sidebar's layout changes under it.
new ResizeObserver(() => updateNav(current?.key, true)).observe($('.nav-w'));

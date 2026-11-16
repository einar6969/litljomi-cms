// list.js: the content list (#/verk, #/frettir, #/starfsfolk). A status filter with the glider, live
// search with highlighting and FLIP reflow, quiet row actions, and the row's title carried into the
// editor's heading (a shared-element view transition).

import { M, anim, finished, measure, flip, growHost, shrinkHost, stagger } from './springs.js';
import { ENTRIES, TYPES, STATUS, icon, when, highlight, escapeHtml, cloud, pl } from './data.js';
import { $, $$, segHTML, bindSeg, smallPill, toast } from './ui.js';
import { S } from './state.js';

let root = null;
let type = 'verk';
let filter = 'all';
let seg = null;
let hovering = false;
let heldReorder = false;
let cleanup = [];

const FILTERS = [
  { value: 'all', label: 'Allt' },
  { value: 'live', label: 'Birt' },
  { value: 'changed', label: 'Óbirtar breytingar' },
  { value: 'draft', label: 'Uppkast' },
];

const entries = () => ENTRIES.filter((e) => e.type === type).sort((a, b) => a.ago - b.ago);

function rowHTML(e) {
  const st = STATUS[e.status];
  const title = e.title.trim() || 'Án titils';
  return `<li class="row" data-id="${e.id}"><a class="t" href="#/${type}/${e.id}"><span class="t-txt" data-title="${escapeHtml(title)}">${escapeHtml(title)}</span></a>
<span class="stat">${smallPill(st)}</span><span class="time mono">${when(e.ago)}</span>
<span class="acts"><button type="button" class="icbtn" data-act="preview" aria-label="Forskoða „${escapeHtml(title)}“" data-tip="Forskoða">${icon('arrowUpRight')}</button><button type="button" class="icbtn" data-act="copy" aria-label="Afrita slóð „${escapeHtml(
    title,
  )}“" data-tip="Afrita slóð">${icon('link')}</button></span></li>`;
}

function counts() {
  const list = entries();
  return {
    all: list.length,
    live: list.filter((e) => e.status === 'live').length,
    changed: list.filter((e) => e.status === 'changed').length,
    draft: list.filter((e) => e.status === 'draft').length,
  };
}

export function render({ type: t, query }) {
  type = t;
  const saved = S.listState[type] || {};
  filter = query?.s || saved.status || 'all';
  const q = saved.q || '';
  const T = TYPES[type];
  const c = counts();
  return `<div class="page page-list">
<div class="head"><div class="head-t"><h1>${T.label}</h1><span class="count" id="count">${pl(c.all, 'færsla', 'færslur')}</span></div>
<button type="button" class="btn btn-ink" id="new">${icon('plus')}Ný færsla</button></div>
<div class="tools" role="search" aria-label="Leit og sía">
<div class="search">${icon('search')}<input class="inp" id="q" type="search" placeholder="Leita í titlum" aria-label="Leita í titlum" value="${escapeHtml(q)}" autocomplete="off"><span class="kbd" aria-hidden="true">/</span></div>
${segHTML(
  FILTERS.map((f) => ({ ...f, n: c[f.value] })),
  filter,
  { label: 'Staða' },
)}
</div>
<div class="rows rows-card" id="rows">
<div class="rows-head" aria-hidden="true"><span>Titill</span><span>Staða</span><span>Breytt</span><span></span></div>
<ol id="list" aria-label="Færslur">${entries().map(rowHTML).join('')}</ol>
<div class="empty" id="empty" hidden>${cloud()}<p>Engar færslur passa við leitina.</p><button type="button" class="btn btn-line btn-sm" id="clear">Hreinsa síu</button></div>
</div>
</div>`;
}

function matches(e, q) {
  const okStatus = filter === 'all' || e.status === filter;
  const title = e.title.trim() || 'Án titils';
  const hl = highlight(title, q);
  return { ok: okStatus && hl !== null, hl };
}

/** Filter and search: rows that stay travel (FLIP), rows that leave fade where they were, rows that
 *  come arrive 18 ms apart. The card's edge travels with them. */
function apply({ animate = true } = {}) {
  const list = $('#list', root);
  const q = $('#q', root).value;
  S.listState[type] = { q, status: filter };
  const rows = $$('.row', list);
  // Finish any rows still leaving from the last change.
  for (const r of rows) {
    if (r.dataset.leaving) {
      for (const a of r.getAnimations()) a.cancel();
      r.removeAttribute('style');
      delete r.dataset.leaving;
      r.hidden = true;
    }
  }
  const before = rows.filter((r) => !r.hidden);
  const first = measure(before);
  const card = $('#rows', root);
  const h0 = card.getBoundingClientRect().height;
  const olr = list.getBoundingClientRect();
  const show = [];
  for (const r of rows) {
    const e = ENTRIES.find((x) => x.id === r.dataset.id);
    const { ok, hl } = matches(e, q);
    const txt = $('.t-txt', r);
    if (ok) {
      txt.innerHTML = hl;
      show.push(r);
    }
  }
  const leaving = before.filter((r) => !show.includes(r));
  const entering = show.filter((r) => r.hidden);
  const rich = animate && M.rich;
  if (rich) {
    for (const r of leaving) {
      const rr = first.get(r);
      r.dataset.leaving = '1';
      Object.assign(r.style, { position: 'absolute', left: '0', right: '0', top: `${rr.top - olr.top}px`, zIndex: '0', pointerEvents: 'none' });
      finished(anim(r, [{ opacity: 1 }, { opacity: 0, transform: 'scale(.985)' }], { spring: 'exit', fill: 'forwards' })).then(() => {
        if (!r.dataset.leaving) return;
        for (const a of r.getAnimations()) a.cancel();
        r.removeAttribute('style');
        delete r.dataset.leaving;
        r.hidden = true;
      });
    }
  } else {
    for (const r of leaving) r.hidden = true;
  }
  for (const r of show) r.hidden = false;
  edges();
  const none = show.length === 0;
  const empty = $('#empty', root);
  const wasEmpty = !empty.hidden;
  empty.hidden = !none;
  $('#rows .rows-head', root).hidden = none;
  const h1 = card.getBoundingClientRect().height;
  if (rich) {
    flip(first);
    entering.forEach((r, i) =>
      anim(r, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { spring: 'glide', delay: stagger(i), fill: 'backwards' }),
    );
    if (none && !wasEmpty) anim(empty, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { spring: 'glide', delay: 60, fill: 'backwards' });
    if (h1 > h0) growHost(card, h0, h1);
    else if (h1 < h0) shrinkHost(card, h0, h1);
  } else if (animate && M.isNew) {
    entering.forEach((r) => anim(r, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 160 }));
  }
  const c = show.length;
  $('#count', root).textContent = q || filter !== 'all' ? `${c} af ${entries().length}` : pl(c, 'færsla', 'færslur');
}

/** First and last visible rows carry the card's corners and no top rule. */
function edges() {
  const vis = $$('#list .row', root).filter((r) => !r.hidden && !r.dataset.leaving);
  for (const r of $$('#list .row', root)) r.classList.remove('first', 'last');
  vis[0]?.classList.add('first');
  vis[vis.length - 1]?.classList.add('last');
}

export function mount(el) {
  root = el;
  cleanup = [];
  hovering = false;
  heldReorder = false;
  const q = $('#q', root);
  const list = $('#list', root);
  seg = bindSeg($('.seg', root), async (v, b) => {
    filter = v;
    if (S.scn.slow) {
      // The glider has already moved; the waiting shows where it was touched.
      b.insertAdjacentHTML('beforeend', '<span class="pend" aria-hidden="true"></span>');
      list.style.opacity = M.isNew ? '.55' : '';
      list.style.transition = `opacity ${160 * M.slow}ms`;
      await new Promise((r) => setTimeout(r, 1100 * M.slow));
      b.querySelector('.pend')?.remove();
      list.style.opacity = '';
      if (!root || filter !== v) return;
    }
    apply();
  });
  apply({ animate: false });

  q.addEventListener('input', () => apply());
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && q.value) {
      e.stopPropagation();
      q.value = '';
      apply();
    }
  });
  $('#clear', root).addEventListener('click', () => {
    q.value = '';
    filter = 'all';
    seg.set('all');
    apply();
    q.focus();
  });

  $('#new', root).addEventListener('click', () => {
    const ids = ENTRIES.map((e) => +e.id);
    const id = String(Math.max(...ids) + 1);
    ENTRIES.push({ id, type, title: '', status: 'draft', ago: 0, category: '', body: '', images: [], location: '', role: '', email: '', history: [] });
    S.focusTitle = true;
    location.hash = `#/${type}/${id}`;
  });

  // Opening a row: pressed at once; its title is marked to travel into the editor's heading. On a
  // slow network the row says it is opening (a spinner after its title) before anything moves.
  list.addEventListener('click', (e) => {
    const a = e.target.closest('a.t');
    const act = e.target.closest('[data-act]');
    if (act) {
      e.preventDefault();
      const row = act.closest('.row');
      const t = $('.t-txt', row).dataset.title;
      if (act.dataset.act === 'copy') {
        navigator.clipboard?.writeText(`https://demo.example/${type}/${row.dataset.id}`).catch(() => {});
        toast({ title: 'Slóð afrituð', body: t });
      } else toast({ title: 'Opnar forskoðun…', body: t });
      return;
    }
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const row = a.closest('.row');
    S.sharedTitle = row.dataset.id;
    if (S.scn.slow) {
      e.preventDefault();
      row.setAttribute('data-pending', '');
      setTimeout(() => {
        row.removeAttribute('data-pending');
        location.hash = a.getAttribute('href');
      }, 1200 * M.slow);
    }
  });

  // Principle 7: a list never reorders while it is being read.
  const card = $('#rows', root);
  const enter = () => (hovering = true);
  const leave = () => {
    hovering = card.matches(':focus-within');
    if (!hovering && heldReorder) reorder();
  };
  card.addEventListener('pointerenter', enter);
  card.addEventListener('pointerleave', leave);
  card.addEventListener('focusin', enter);
  card.addEventListener('focusout', () => setTimeout(leave));

  const onKey = (e) => {
    if (e.key === '/' && !e.target.closest('input, textarea, [contenteditable=true]')) {
      e.preventDefault();
      q.focus();
    }
  };
  addEventListener('keydown', onKey);
  cleanup.push(() => removeEventListener('keydown', onKey));

  S.hooks = { remote: remoteUpdate };
}

/** Return trip from the editor: name the row's title so it can receive the heading. */
export function markShared(id) {
  const row = root && $(`.row[data-id="${id}"]`, root);
  if (!row || row.hidden) return null;
  return $('.t-txt', row);
}

/** Another editor saved an entry: its row changes in place, and moves to the top only once nobody
 *  is reading the list. */
function remoteUpdate() {
  if (!root) return;
  const candidates = entries().filter((e) => e.status === 'live');
  const e = candidates[candidates.length - 1] || entries()[entries().length - 1];
  if (!e) return;
  e.status = 'changed';
  e.ago = 0;
  const row = $(`.row[data-id="${e.id}"]`, root);
  if (row) {
    const stat = $('.stat', row);
    stat.innerHTML = smallPill(STATUS.changed);
    $('.time', row).textContent = when(0);
    if (M.isNew) anim(stat.firstElementChild, [{ opacity: 0, transform: M.rich ? 'scale(.92)' : 'none' }, { opacity: 1, transform: 'none' }], { spring: 'arrive' });
    if (M.rich) anim(row, [{ backgroundColor: '#fcf3e2' }, { backgroundColor: '#fff' }], { spring: 'ease', duration: 1400 });
  }
  toast({ title: 'Annar ritstjóri vistaði', body: e.title });
  if (hovering) heldReorder = true;
  else reorder();
}

function reorder() {
  heldReorder = false;
  if (!root) return;
  const list = $('#list', root);
  const rows = $$('.row', list);
  const first = measure(rows.filter((r) => !r.hidden));
  const order = entries().map((e) => e.id);
  rows.sort((a, b) => order.indexOf(a.dataset.id) - order.indexOf(b.dataset.id)).forEach((r) => list.append(r));
  edges();
  flip(first, { spring: 'glide' });
  apply({ animate: false });
}

export function unmount() {
  for (const fn of cleanup) fn();
  cleanup = [];
  S.hooks = {};
  root = null;
}

export function topInfo({ type: t }) {
  return { name: TYPES[t].label, crumbs: [{ label: TYPES[t].label }] };
}

export const note = [
  'Click the status filter: the glider travels, rows that stay move to their new place, rows that leave fade where they were, new ones arrive 18 ms apart. Type in the search (or press /): matches are marked as you type; "gardur" finds Garður.',
  'Hover a row: its quiet actions appear without moving anything else. Open a row: its title travels into the editor\'s heading, and "Til baka í lista" carries it back.',
  'Hover the list and press "Another editor saves": the row updates in place but only moves to the top once the pointer leaves (a list never reorders while it is read). With "Slow network", the touched filter or row shows the wait.',
];

export const scenarios = ['slow', 'remote'];

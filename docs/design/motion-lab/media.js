// media.js: the library (#/myndasafn) and the picker dialog opened from the editor's images field.
// The picker opens from its invoker, its grid staggers in, selection shows numbered badges that
// arrive on a spring, and the editor flies the chosen images into the field. The library has a drop
// zone that glows on drag-over and simulated uploads with progress.

import { M, anim, finished, measure, flip, revealBlock, wait, stagger } from './springs.js';
import { ART, artSrc, icon, escapeHtml } from './data.js';
import { $, $$, openDialog, staggerIn, toast } from './ui.js';
import { S } from './state.js';

/* ------------------------------------------------------------------------------ picker */

let picked = [];
let onConfirmCb = null;

export function openPicker(invoker, { onConfirm }) {
  const dlg = $('#picker');
  picked = [];
  onConfirmCb = onConfirm;
  dlg.innerHTML = `<div class="picker-head"><h2 id="picker-h">Velja myndir úr safni</h2><button type="button" class="icbtn" data-close aria-label="Loka">${icon('close')}</button></div>
<div class="picker-body"><div class="picker-grid" role="group" aria-label="Myndir í safninu">${ART.map(
    (a, i) =>
      `<button type="button" class="pcard" data-id="${a.id}" aria-pressed="false" tabindex="${i === 0 ? 0 : -1}"><span class="lib-thumb"><img src="${artSrc(a.id)}" alt="" draggable="false"></span><span class="lib-name">${escapeHtml(
        a.name,
      )}</span></button>`,
  ).join('')}</div></div>
<div class="picker-foot"><span class="sel-n" id="sel-n" aria-live="polite"></span><button type="button" class="btn btn-line" data-close>Hætta við</button><button type="button" class="btn btn-ink" id="pick-ok" disabled>Velja myndir</button></div>`;
  openDialog(dlg, invoker);
  const cards = $$('.pcard', dlg);
  staggerIn(cards, { y: 8, step: 22, scale: 0.98 });
  requestAnimationFrame(() => cards[0]?.focus({ preventScroll: true }));
  bindPicker(dlg, cards);
}

function cols(grid) {
  return getComputedStyle(grid).gridTemplateColumns.split(' ').length;
}

function bindPicker(dlg, cards) {
  const grid = $('.picker-grid', dlg);
  dlg.onclick = (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) {
      dlg.close();
      return;
    }
    const c = e.target.closest('.pcard');
    if (c) toggle(c);
    if (e.target.closest('#pick-ok')) confirm(dlg);
  };
  grid.onkeydown = (e) => {
    const i = cards.indexOf(document.activeElement);
    if (i < 0) return;
    const n = cols(grid);
    const map = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: n, ArrowUp: -n };
    if (!(e.key in map)) return;
    e.preventDefault();
    const j = Math.max(0, Math.min(cards.length - 1, i + map[e.key]));
    cards[i].tabIndex = -1;
    cards[j].tabIndex = 0;
    cards[j].focus();
  };
}

function toggle(card) {
  const id = card.dataset.id;
  const at = picked.indexOf(id);
  if (at >= 0) {
    picked.splice(at, 1);
    card.setAttribute('aria-pressed', 'false');
    const b = $('.badge', card);
    if (b) {
      if (M.rich) finished(anim(b, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.5)' }], { spring: 'exit', fill: 'forwards' })).then(() => b.remove());
      else b.remove();
    }
  } else {
    picked.push(id);
    card.setAttribute('aria-pressed', 'true');
    const b = document.createElement('span');
    b.className = 'badge';
    b.setAttribute('aria-hidden', 'true');
    b.innerHTML = `<span>${picked.length}</span>`;
    $('.lib-thumb', card).append(b);
    if (M.rich) anim(b, [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'none' }], { spring: 'arrive' });
    else if (M.isNew) anim(b, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 160 });
  }
  renumber();
  count();
}

/** When an earlier choice is removed, the later badges count down; the digit slides. */
function renumber() {
  const dlg = $('#picker');
  picked.forEach((id, i) => {
    const b = $(`.pcard[data-id="${id}"] .badge:not([style*="opacity: 0"])`, dlg);
    if (!b) return;
    const s = b.firstElementChild;
    const n = String(i + 1);
    if (s.textContent === n) return;
    s.textContent = n;
    if (M.rich) anim(s, [{ transform: 'translateY(6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { spring: 'snap' });
  });
}

function count() {
  const n = picked.length;
  const ok = $('#pick-ok');
  const sel = $('#sel-n');
  const before = ok.textContent;
  ok.disabled = n === 0;
  ok.textContent = n === 0 ? 'Velja myndir' : n === 1 ? 'Velja mynd' : `Velja ${n} myndir`;
  sel.textContent = n === 0 ? '' : n === 1 ? '1 mynd valin' : `${n} myndir valdar`;
  if (M.rich && before !== ok.textContent && n > 0) anim(ok, [{ transform: 'scale(.97)' }, { transform: 'none' }], { spring: 'arrive' });
}

function confirm(dlg) {
  if (!picked.length) return;
  const rects = picked.map((id) => {
    const img = $(`.pcard[data-id="${id}"] img`, dlg);
    return img.getBoundingClientRect();
  });
  if (M.rich) for (const id of picked) $(`.pcard[data-id="${id}"] .lib-thumb`, dlg).style.visibility = 'hidden';
  const ids = [...picked];
  dlg.close();
  onConfirmCb?.(ids, rects);
}

/* ----------------------------------------------------------------------------- library */

let root = null;
let uploads = 0;
let dragDepth = 0;

function cardHTML(a, src) {
  return `<figure class="lib-card" data-id="${a.id}"><div class="lib-thumb"><img src="${src || artSrc(a.id)}" alt="" draggable="false"></div><figcaption><div class="lib-name">${escapeHtml(a.name)}</div><div class="lib-meta">${
    a.dims
  } · ${a.size}</div></figcaption></figure>`;
}

function countLine() {
  const n = ART.length;
  const u = ART.filter((a) => !a.used).length;
  return `${n} skrár, ${u} ónotaðar`;
}

export function render() {
  return `<div class="page page-lib">
<div class="head"><div class="head-t"><h1>Myndasafn</h1><span class="count" id="lib-count">${countLine()}</span></div>
<button type="button" class="btn btn-ink lift" id="up-btn"><svg class="ic ic-up" viewBox="0 0 24 24" aria-hidden="true"><g class="arr"><path d="M12 15V4M7 9l5-5 5 5"/></g><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/></svg>Hlaða upp</button>
<input type="file" id="up-file" accept="image/*" multiple hidden></div>
<div class="drop" id="drop"><svg class="ic ic-up" viewBox="0 0 24 24" aria-hidden="true"><g class="arr"><path d="M12 15V4M7 9l5-5 5 5"/></g><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/></svg><span><strong>Hlaða upp skrám</strong> eða dragðu skrár hingað</span></div>
<section class="card queue" id="queue" aria-label="Hlaða upp skrám" hidden><ol id="qlist"></ol></section>
<div class="lib-grid" id="grid">${ART.map((a) => cardHTML(a)).join('')}</div>
</div>`;
}

export function mount(el) {
  root = el;
  staggerIn($$('.lib-card', root), { y: 8, step: 18 });
  const file = $('#up-file', root);
  $('#up-btn', root).addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    upload([...file.files]);
    file.value = '';
  });
  const drop = $('#drop', root);
  drop.addEventListener('click', () => file.click());
  const over = (on) => (on ? drop.setAttribute('data-over', '') : drop.removeAttribute('data-over'));
  const onEnter = (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
    dragDepth++;
    over(true);
  };
  const onOver = (e) => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault();
  };
  const onLeave = () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) over(false);
  };
  const onDrop = (e) => {
    e.preventDefault();
    dragDepth = 0;
    over(false);
    upload([...(e.dataTransfer?.files || [])]);
  };
  // The whole page takes the file; the zone lights up to say where it goes.
  for (const [t, f] of [
    ['dragenter', onEnter],
    ['dragover', onOver],
    ['dragleave', onLeave],
    ['drop', onDrop],
  ])
    root.addEventListener(t, f);
  S.hooks = {
    dragOver: () => (drop.hasAttribute('data-over') ? over(false) : over(true)),
    upload: () => upload(null),
  };
}

export function unmount() {
  root = null;
  S.hooks = {};
}

/** Simulated uploads: a queue row per file, progress in steps, processing, then the card arrives. */
async function upload(files) {
  if (!root) return;
  const fake = !files || !files.length;
  const list = fake
    ? [
        { name: 'nyr-gardur-01.jpg', src: artSrc(['a2', 'a10', 'a12'][uploads % 3]) },
        { name: 'nyr-gardur-02.jpg', src: artSrc(['a6', 'a11', 'a14'][uploads % 3]) },
        { name: 'leiksvaedi-skissa.jpg', src: artSrc(['a3', 'a8', 'a16'][uploads % 3]) },
      ]
    : files.slice(0, 6).map((f, i) => ({ name: f.name, src: f.type.startsWith('image/') ? URL.createObjectURL(f) : artSrc(ART[i % ART.length].id) }));
  uploads++;
  const queue = $('#queue', root);
  const qlist = $('#qlist', root);
  const rows = list.map((f) => {
    const li = document.createElement('li');
    li.className = 'qrow';
    li.innerHTML = `<img src="${f.src}" alt=""><div><div class="qname">${escapeHtml(f.name)}</div><div class="qbar"><b></b></div></div><span class="qstat">Í bið</span>`;
    return li;
  });
  const grid = $('#grid', root);
  if (queue.hidden) {
    for (const r of rows) qlist.append(r);
    await revealBlock(queue, { show: true, movers: [grid] });
  } else {
    const first = measure([grid]);
    for (const r of rows) qlist.append(r);
    flip(first);
    if (M.rich) rows.forEach((r, i) => anim(r, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 200, delay: i * 40, fill: 'backwards' }));
  }
  await Promise.all(rows.map((r, i) => progress(r, list[i], i)));
  if (!root) return;
  toast({ title: list.length === 1 ? '1 skrá er komin í safnið.' : `${list.length} skrár eru komnar í safnið.` });
  await wait(1400);
  if (!root) return;
  // The finished rows leave; the grid travels up after them.
  const done = $$('.qrow[data-done]', qlist);
  if (done.length === $$('.qrow', qlist).length) {
    await revealBlock(queue, { show: false, movers: [grid] });
    qlist.innerHTML = '';
  } else {
    const first = measure([grid, ...$$('.qrow:not([data-done])', qlist)]);
    done.forEach((r) => r.remove());
    flip(first);
  }
}

async function progress(row, f, i) {
  const bar = $('.qbar b', row);
  const stat = $('.qstat', row);
  await new Promise((r) => setTimeout(r, (i * 260 + 120) * M.slow));
  let p = 0;
  while (p < 100 && root) {
    p = Math.min(100, p + 8 + Math.random() * 22);
    stat.textContent = `Hleð upp… ${Math.round(p)} %`;
    bar.style.transition = M.isNew ? `transform ${220 * M.slow}ms cubic-bezier(.2,.7,.2,1)` : 'none';
    bar.style.transform = `scaleX(${p / 100})`;
    await new Promise((r) => setTimeout(r, ((S.scn.slow ? 520 : 180) + Math.random() * 120) * M.slow));
  }
  if (!root) return;
  stat.textContent = 'Vinn úr skránni…';
  await new Promise((r) => setTimeout(r, (S.scn.slow ? 1400 : 600) * M.slow));
  if (!root) return;
  row.setAttribute('data-done', '');
  stat.innerHTML = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M20 6 9 17l-5-5" style="stroke-dasharray:1"/></svg>Lokið`;
  if (M.rich) anim($('path', stat), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { spring: 'glide' });
  // Its card arrives at the head of the grid; the others make room (FLIP).
  const grid = $('#grid', root);
  const a = { id: `u${Date.now()}${i}`, name: f.name, dims: '2400×1600', size: '1,1 MB' };
  const first = measure($$('.lib-card', grid).slice(0, 24));
  const t = document.createElement('div');
  t.innerHTML = cardHTML(a, f.src);
  const card = t.firstElementChild;
  grid.prepend(card);
  flip(first, { spring: 'glide' });
  if (M.rich) anim(card, [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { spring: 'arrive' });
  else if (M.isNew) anim(card, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 200 });
  const n = grid.children.length;
  const unused = ART.filter((x) => !x.used).length + (n - ART.length);
  $('#lib-count', root).textContent = `${n} skrár, ${unused} ónotaðar`;
}

export function topInfo() {
  return { name: 'Myndasafn', crumbs: [{ label: 'Myndasafn' }] };
}

export const note = [
  'The grid staggers in, 18 ms apart and capped at 8. Drag an image file from your desktop over the page: the drop zone lights up and the upload arrow lifts. Drop it and it uploads here (locally, nothing leaves the browser).',
  'No file at hand? "Simulate upload" adds three: progress, processing, a drawn check, then each card arrives at the head of the grid while the others make room.',
  'The picker is in the editor: Verk → an entry → Bæta við úr safni.',
];

export const scenarios = ['slow', 'dragOver', 'upload'];
export { stagger };

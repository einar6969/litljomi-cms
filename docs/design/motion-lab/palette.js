// palette.js: the experimental command palette (⌘K / Ctrl+K). Search pages and entries by title; the
// glider travels with the highlight; Enter goes there; Esc closes and focus returns to the invoker.

import { placeGlider } from './springs.js';
import { ENTRIES, TYPES, PAGES, icon, highlight } from './data.js';
import { $, $$, openDialog } from './ui.js';

const EXTRA = [{ key: 'efnividur', label: 'Efniviður', hash: '#/efnividur', icon: 'sliders' }];

let active = 0;
let items = [];

export function openPalette(invoker = null) {
  const dlg = $('#pal');
  if (dlg.open) return;
  dlg.innerHTML = `<div class="pal-in">${icon('search', { size: 20 })}<input id="pal-q" type="text" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" placeholder="Leita að færslu eða síðu…" aria-label="Leita að færslu eða síðu" autocomplete="off" spellcheck="false"><span class="kbd" aria-hidden="true">Esc</span></div>
<div class="pal-list" id="pal-list" role="listbox" aria-label="Niðurstöður"></div>
<div class="pal-foot" aria-hidden="true"><span><span class="kbd">↑</span><span class="kbd">↓</span> velja</span><span><span class="kbd">↵</span> opna</span><span><span class="kbd">Esc</span> loka</span></div>`;
  openDialog(dlg, invoker);
  const q = $('#pal-q', dlg);
  q.focus();
  draw('');
  q.addEventListener('input', () => draw(q.value));
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(active);
    }
  });
  const list = $('#pal-list', dlg);
  list.addEventListener('pointermove', (e) => {
    const o = e.target.closest('.pal-o');
    if (o) {
      const i = +o.dataset.i;
      if (i !== active) setActive(i, false);
    }
  });
  list.addEventListener('click', (e) => {
    const o = e.target.closest('.pal-o');
    if (o) go(+o.dataset.i);
  });
}

function draw(q) {
  const dlg = $('#pal');
  const list = $('#pal-list', dlg);
  const pages = [...PAGES, ...EXTRA]
    .map((p) => ({ ...p, hl: highlight(p.label, q) }))
    .filter((p) => p.hl !== null)
    .map((p) => ({ kind: 'page', label: p.label, hl: p.hl, hash: p.hash, icon: p.icon }));
  const entries = ENTRIES.map((e) => ({ e, hl: highlight(e.title.trim() || 'Án titils', q) }))
    .filter((x) => x.hl !== null)
    .sort((a, b) => a.e.ago - b.e.ago)
    .slice(0, q ? 12 : 6)
    .map(({ e, hl }) => ({ kind: 'entry', label: e.title, hl, hash: `#/${e.type}/${e.id}`, icon: TYPES[e.type].icon, type: TYPES[e.type].singular }));
  items = [...pages, ...entries];
  let html = '<span class="glider" aria-hidden="true"></span>';
  let i = 0;
  if (pages.length) {
    html += `<div class="pal-h" role="presentation">Síður</div>`;
    for (const p of pages) html += opt(p, i++);
  }
  if (entries.length) {
    html += `<div class="pal-h" role="presentation">${q ? 'Færslur' : 'Nýlegar færslur'}</div>`;
    for (const p of entries) html += opt(p, i++);
  }
  if (!items.length) html += '<p class="pal-none">Engar færslur passa við leitina.</p>';
  list.innerHTML = html;
  active = 0;
  setActive(0, false, true);
}

function opt(p, i) {
  return `<div class="pal-o" role="option" id="pal-${i}" data-i="${i}" aria-selected="false">${icon(p.icon)}<span>${p.hl}</span>${p.type ? `<span class="ty">${p.type}</span>` : ''}</div>`;
}

function setActive(i, scroll = true, instant = false) {
  const dlg = $('#pal');
  const opts = $$('.pal-o', dlg);
  if (!opts.length) {
    placeGlider($('.glider', dlg), null);
    return;
  }
  active = i;
  opts.forEach((o, j) => o.setAttribute('aria-selected', String(j === i)));
  $('#pal-q', dlg).setAttribute('aria-activedescendant', opts[i].id);
  placeGlider($('.glider', dlg), opts[i], { spring: 'snap', instant });
  if (scroll) opts[i].scrollIntoView({ block: 'nearest' });
}

function go(i) {
  const it = items[i];
  if (!it) return;
  const dlg = $('#pal');
  dlg._invoker = null;
  dlg.close();
  location.hash = it.hash;
}

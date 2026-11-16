// dash.js: Yfirlit (#/). The greeting, the waiting band, the content cards with tabular counts and
// the experimental pointer light, and the recent changes.

import { M } from './springs.js';
import { ENTRIES, TYPES, STATUS, ART, TENANT, icon, when, escapeHtml, pl } from './data.js';
import { $, $$, smallPill, staggerIn } from './ui.js';

let root = null;
let firstVisit = true;
let raf = 0;

function greeting() {
  const h = new Date().getHours();
  return h < 5 || h >= 18 ? 'Gott kvöld.' : 'Góðan daginn.';
}

function card(key) {
  if (key === 'myndasafn') {
    const u = ART.filter((a) => !a.used).length;
    return `<a class="card tc lit" href="#/myndasafn"><span class="tc-h"><span>${icon('image')}Myndasafn</span>${icon('arrowRight')}</span><span class="tc-n">${ART.length}</span><span class="tc-m">${pl(
      u,
      'ónotuð',
      'ónotaðar',
    )}</span></a>`;
  }
  const T = TYPES[key];
  const list = ENTRIES.filter((e) => e.type === key);
  const drafts = list.filter((e) => e.status === 'draft').length;
  const waiting = list.filter((e) => e.status === 'changed').length;
  const one = (n) => n % 10 === 1 && n % 100 !== 11;
  const meta =
    [drafts ? `${drafts} uppkast` : '', waiting ? `${waiting} ${one(waiting) ? 'bíður' : 'bíða'} birtingar` : ''].filter(Boolean).join(', ') || 'Allt birt';
  return `<a class="card tc lit" href="#/${key}"><span class="tc-h"><span>${icon(T.icon)}${T.label}</span>${icon('arrowRight')}</span><span class="tc-n">${list.length}</span><span class="tc-m">${meta}</span></a>`;
}

export function render() {
  const waiting = ENTRIES.filter((e) => e.status === 'changed').length;
  const lastLive = ENTRIES.filter((e) => e.history.length).sort((a, b) => a.history[0].ago - b.history[0].ago)[0];
  const recent = [...ENTRIES].sort((a, b) => a.ago - b.ago).slice(0, 6);
  const bandTitle = waiting ? (waiting % 10 === 1 && waiting % 100 !== 11 ? `${waiting} breyting bíður birtingar.` : `${waiting} breytingar bíða birtingar.`) : 'Vefurinn þinn er uppfærður.';
  return `<div class="page page-home">
<div class="hello"><p class="ten-n">${TENANT.name}</p><h1>${greeting()}</h1></div>
<section class="band" aria-labelledby="band-h"><div class="band-t"><span class="tag-go">Í loftinu</span><h2 id="band-h">${bandTitle}</h2>
<p class="band-meta">Síðast birt <span class="mono">${lastLive ? when(lastLive.history[0].ago) : ''}</span></p></div>
${waiting ? `<a class="btn btn-ink nudge-r" href="#/verk?s=changed">Skoða breytingar${icon('arrowRight')}</a>` : `<a class="btn btn-line nudge-ur" href="#/">Skoða vef${icon('arrowUpRight')}</a>`}</section>
<section aria-labelledby="cards-h"><h2 class="sec-h" id="cards-h">Efnisflokkar</h2><div class="cards">${['verk', 'frettir', 'starfsfolk', 'myndasafn'].map(card).join('')}</div></section>
<section aria-labelledby="recent-h"><h2 class="sec-h" id="recent-h">Nýlegar breytingar</h2>
<div class="rows rows-card recent"><div class="rows-head" aria-hidden="true"><span>Titill</span><span>Tegund</span><span>Staða</span><span>Breytt</span></div>
<ol>${recent
    .map(
      (e, i) => `<li class="row${i === 0 ? ' first' : ''}${i === recent.length - 1 ? ' last' : ''}"><a class="t" href="#/${e.type}/${e.id}"><span class="t-txt">${escapeHtml(e.title.trim() || 'Án titils')}</span></a>
<span class="ty-l">${TYPES[e.type].singular}</span><span class="stat">${smallPill(STATUS[e.status])}</span><span class="time mono">${when(e.ago)}</span></li>`,
    )
    .join('')}</ol></div></section>
</div>`;
}

export function mount(el) {
  root = el;
  // One orchestrated moment on the first visit only: the greeting and cards settle in.
  if (firstVisit) {
    firstVisit = false;
    staggerIn([$('.hello', root), $('.band', root), ...$$('.tc', root), $('.recent', root)], { y: 8, step: 40, cap: 6 });
  }
  // The pointer light: two CSS variables, written once per frame.
  root.addEventListener('pointermove', (e) => {
    const c = e.target.closest('.lit');
    if (!c || !M.isNew) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const r = c.getBoundingClientRect();
      c.style.setProperty('--mx', `${e.clientX - r.left}px`);
      c.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  });
}

export function unmount() {
  cancelAnimationFrame(raf);
  root = null;
}

export function topInfo() {
  return { name: 'Yfirlit', crumbs: [{ label: 'Yfirlit' }], home: true };
}

export const note = [
  'The first visit has one orchestrated moment: the greeting and cards settle in, 40 ms apart. After that, pages change through a quiet view transition (a few px and a cross-fade, in the direction you moved).',
  'Move the pointer over the content cards: a faint light follows it, and the edge brightens near the pointer (experimental, switch it off below). "Skoða breytingar" opens Verk already filtered to Óbirtar breytingar.',
  'Press ⌘K or Ctrl+K for the command palette.',
];

export const scenarios = [];

// mat.js: Efniviður (#/efnividur). Today's production components beside the proposed ones, and the
// springs measured. This page always shows both, whatever "Bera saman" says.

import { M, SOLVED, SPRINGS, solve, anim, springAt } from './springs.js';
import { icon, escapeHtml } from './data.js';
import { $, $$, segHTML, bindSeg, togHTML, bindTog, pillHTML, morphPill, setSave, toast, openMenu } from './ui.js';

let root = null;

const BUTTONS = `<button type="button" class="btn btn-go">Birta</button><button type="button" class="btn btn-ink">${icon('plus')}Ný færsla</button><button type="button" class="btn btn-line">Forskoða</button><button type="button" class="btn btn-quiet">Hætta við</button><button type="button" class="btn btn-off">Taka af vef</button>`;

const TOOLS = [
  ['bold', 'Feitletrað'],
  ['italic', 'Skáletrað'],
  ['heading', 'Fyrirsögn'],
  ['bulletList', 'Punktalisti'],
  ['quote', 'Tilvitnun'],
  ['link', 'Tengill'],
];

const STATES = [
  { label: 'Uppkast', tone: 'neutral' },
  { label: 'Óbirtar breytingar', tone: 'warning' },
  { label: 'Í birtingu…', tone: 'progress' },
  { label: 'Bíður eftir vefnum', tone: 'progress' },
  { label: 'Birt á vef', tone: 'ok', icon: 'check' },
];

const CATS = ['Almenningsrými', 'Garðar', 'Leiksvæði', 'Skólalóðir', 'Stígar og útivist', 'Skipulag'];

function row(title, note, now, nw, { full = false } = {}) {
  if (full) return `<div class="mat-row full"><div class="mat-l"><h2>${title}</h2><p>${note}</p></div><div class="mat-c mat-full">${nw}</div></div>`;
  return `<div class="mat-row"><div class="mat-l"><h2>${title}</h2><p>${note}</p></div><div class="mat-c now"><span class="mat-tag">Núverandi</span>${now}</div><div class="mat-c nw"><span class="mat-tag">Nýtt</span>${nw}</div></div>`;
}

function curve(name, pts, spec) {
  const W = 200;
  const H = 70;
  const y = (v) => H + 10 - v * H;
  const path = (p) => p.map((v, i) => `${i ? 'L' : 'M'}${((i / (p.length - 1)) * W).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} 92" preserveAspectRatio="none" aria-hidden="true"><path class="grid-l" d="M0 ${y(1)}H${W}M0 ${y(0)}H${W}"/>${spec ? `<path class="spec" d="${path(spec)}"/>` : ''}<path class="curve" d="${path(pts)}"/></svg>`;
}

function springs() {
  return `<div class="spr">${Object.entries(SPRINGS)
    .map(([name, s]) => {
      const r = SOLVED[name];
      let spec = null;
      let specLine = '';
      if (s.specDamping) {
        const sp = solve({ stiffness: s.stiffness, damping: s.specDamping });
        const n = r.points.length - 1;
        spec = r.points.map((_, i) => springAt(s.stiffness, s.specDamping, 1, ((i / n) * r.duration) / 1000));
        specLine = `<dt>Table (${s.stiffness} / ${s.specDamping})</dt><dd>${(sp.overshoot * 100).toFixed(1)} % over</dd>`;
      }
      return `<div class="card spr-c"><h3>--spring-${name}</h3>${curve(name, r.points, spec)}<dl>
<dt>Stiffness / damping</dt><dd>${s.stiffness} / ${s.damping}</dd>
<dt>Damping ratio</dt><dd>${r.zeta.toFixed(3)}</dd>
<dt>Settles (2 %)</dt><dd>${r.settle} ms</dd>
<dt>Duration (0.1 %)</dt><dd>${r.duration} ms</dd>
<dt>Overshoot</dt><dd>${(r.overshoot * 100).toFixed(1)} %</dd>${specLine}</dl>
<div class="spr-track"><span class="spr-ball" data-spring="${name}"></span></div>
<button type="button" class="btn btn-line btn-sm" data-play="${name}">Play</button></div>`;
    })
    .join('')}</div>`;
}

export function render() {
  return `<div class="page page-mat">
<div class="head"><div class="head-t"><h1>Efniviður</h1></div></div>
<p class="mat-intro">The building blocks, today's production behaviour beside the proposed one. Press, hover, tab and toggle both sides. This page always shows both, whatever "Bera saman" says; speed and reduced motion still apply.</p>
<div class="card mat">
<div class="mat-cols"><span></span><span>Núverandi</span><span>Nýtt</span></div>
${row('Hnappar', 'Pressed on pointerdown, released on --spring-snap. Lit from above; the primary is pressed in, not just darker.', BUTTONS, BUTTONS)}
${row(
  'Rofi, val og gátreitur',
  'The toggle\'s thumb travels on a spring; the segmented control has the glider; the check draws itself.',
  `<div class="mat-c col">${togHTML(true, 'Sýna á forsíðu', { now: true })}${segHTML(
    [
      { value: 'a', label: 'Efni' },
      { value: 'b', label: 'Útlit' },
      { value: 'c', label: 'Leitarvélar' },
    ],
    'a',
    { label: 'Flipi', cls: 'seg-now' },
  )}<label class="chk chk-now"><input type="checkbox"><span class="box"><svg viewBox="0 0 24 24"><path pathLength="1" d="M20 6 9 17l-5-5"/></svg></span>Nota sem sjálfgefinn alt-texta</label></div>`,
  `<div class="mat-c col">${togHTML(true, 'Sýna á forsíðu')}${segHTML(
    [
      { value: 'a', label: 'Efni' },
      { value: 'b', label: 'Útlit' },
      { value: 'c', label: 'Leitarvélar' },
    ],
    'a',
    { label: 'Flipi', cls: 'seg-new' },
  )}<label class="chk"><input type="checkbox"><span class="box"><svg viewBox="0 0 24 24"><path pathLength="1" d="M20 6 9 17l-5-5"/></svg></span>Nota sem sjálfgefinn alt-texta</label></div>`,
)}
${row(
  'Reitur og fellivalmynd',
  'Tab into the field: the keyboard ring grows 0 → 3 px. The menu grows from its trigger and leaves faster than it came.',
  `<div class="mat-c col" style="width:100%"><input class="inp" placeholder="Titill" aria-label="Titill (núverandi)"><select class="nsel" aria-label="Flokkur (núverandi)"><option>Veldu…</option>${CATS.map((c) => `<option>${c}</option>`).join('')}</select></div>`,
  `<div class="mat-c col" style="width:100%"><input class="inp" placeholder="Titill" aria-label="Titill (nýtt)"><button type="button" class="sel" id="mat-sel" aria-haspopup="listbox" aria-expanded="false" aria-label="Flokkur (nýtt)"><span class="sv ph">Veldu…</span>${icon(
    'chevronDown',
  )}</button></div>`,
)}
${row(
  'Vísbending',
  'Hover across the toolbar. The first tooltip waits 500 ms; while warm, the next appears at once, without animating in.',
  `<div class="rt-bar" role="toolbar" aria-label="Sniðmótun (núverandi)" style="border:1px solid var(--border);border-radius:8px">${TOOLS.map(([i, l]) => `<button type="button" class="icbtn icbtn-sm" title="${l}" aria-label="${l}">${icon(i)}</button>`).join('')}</div>`,
  `<div class="rt-bar" role="toolbar" aria-label="Sniðmótun (nýtt)" style="border:1px solid var(--border);border-radius:8px">${TOOLS.map(([i, l]) => `<button type="button" class="icbtn icbtn-sm" data-tip="${l}" aria-label="${l}">${icon(i)}</button>`).join('')}</div>`,
)}
${row(
  'Tilkynningar',
  'Today a notice appears in place. Proposed: toasts arrive on --spring-arrive and stack; hover the stack to spread it.',
  `<div class="mat-c col"><button type="button" class="btn btn-line btn-sm" id="note-now">Sýna tilkynningu</button><div id="note-box"></div></div>`,
  `<button type="button" class="btn btn-line btn-sm" id="toast-new">Sýna tilkynningu</button>`,
)}
${row(
  'Staða',
  'The pill\'s width travels between labels, the words cross-fade, the dot changes colour, the check draws.',
  `<div class="mat-c col">${pillHTML(STATES[0], 'id="pill-now"')}<button type="button" class="btn btn-line btn-sm" data-next="now">Næsta staða</button></div>`,
  `<div class="mat-c col">${pillHTML(STATES[0], 'id="pill-new"')}<button type="button" class="btn btn-line btn-sm" data-next="new">Næsta staða</button></div>`,
)}
${row(
  'Tákn og Skýið',
  'An arrow that nudges 2 px, an upload arrow that lifts, a check that draws. Skýið: the save status as the brand mark.',
  `<div class="mat-c col"><div class="mat-c"><a class="btn btn-line btn-sm" href="#/efnividur" onclick="return false">Skoða breytingar${icon('arrowRight')}</a><button type="button" class="btn btn-ink btn-sm">${icon(
    'upload',
  )}Hlaða upp</button></div><div id="save-now-demo"></div><div class="mat-c"><button type="button" class="btn btn-quiet btn-sm" data-save="saving">Vistar…</button><button type="button" class="btn btn-quiet btn-sm" data-save="saved">Vistað</button><button type="button" class="btn btn-quiet btn-sm" data-save="error">Ekki vistað</button></div></div>`,
  `<div class="mat-c col"><div class="mat-c"><a class="btn btn-line btn-sm nudge-r" href="#/efnividur" onclick="return false">Skoða breytingar${icon(
    'arrowRight',
  )}</a><button type="button" class="btn btn-ink btn-sm lift"><svg class="ic ic-up" viewBox="0 0 24 24" aria-hidden="true"><g class="arr"><path d="M12 15V4M7 9l5-5 5 5"/></g><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/></svg>Hlaða upp</button></div><div id="save-new-demo"></div><div class="mat-c"><button type="button" class="btn btn-quiet btn-sm" data-save-new="saving">Vistar…</button><button type="button" class="btn btn-quiet btn-sm" data-save-new="saved">Vistað</button><button type="button" class="btn btn-quiet btn-sm" data-save-new="error">Ekki vistað</button></div></div>`,
)}
${row('Gormar', 'Solved from physics into CSS linear() easings. The dashed red curve is the DIRECTION table\'s 520 / 26, which overshoots past the 4 % cap; the lab uses 520 / 33.', '', springs(), { full: true })}
${row('Dýpt', 'Four elevations and nothing between them: lit from above, a hairline, a warm low shadow.', '', '<div class="elev"><div class="e0">e0 · canvas</div><div class="e1">e1 · cards</div><div class="e2">e2 · menus</div><div class="e3">e3 · dialogs</div></div>', { full: true })}
</div>
</div>`;
}

let stepNow = 0;
let stepNew = 0;
let toastN = 0;
const TOASTS = [
  { title: 'Vistað' },
  { title: 'Birt á vef', body: 'Garður við Strandgötu' },
  { title: 'Ekki tókst að vista. Breytingarnar þínar eru enn á skjánum.', tone: 'bad' },
  { title: '3 skrár eru komnar í safnið.' },
];

export function mount(el) {
  root = el;
  stepNow = 0;
  stepNew = 0;
  bindSeg($('.seg-now', root), null, { instant: true });
  bindSeg($('.seg-new', root));
  for (const t of $$('.tog', root)) bindTog(t);
  $('#mat-sel', root).addEventListener('click', (e) => {
    const b = e.currentTarget;
    openMenu(b, { options: CATS, value: b.dataset.v || '', label: 'Flokkur', onPick: (v) => ((b.dataset.v = v), (b.querySelector('.sv').outerHTML = `<span class="sv">${escapeHtml(v)}</span>`)) });
  });
  $('#note-now', root).addEventListener('click', () => {
    const t = TOASTS[toastN++ % TOASTS.length];
    $('#note-box', root).innerHTML = `<div class="note${t.tone === 'bad' ? ' note-error' : ' note-success'}">${icon(t.tone === 'bad' ? 'alert' : 'check')}<span>${escapeHtml(t.title)}</span></div>`;
  });
  $('#toast-new', root).addEventListener('click', () => toast(TOASTS[toastN++ % TOASTS.length]));
  root.addEventListener('click', (e) => {
    const n = e.target.closest('[data-next]');
    if (n) {
      if (n.dataset.next === 'now') {
        stepNow = (stepNow + 1) % STATES.length;
        morphPill($('#pill-now', root), STATES[stepNow], { instant: true });
      } else {
        stepNew = (stepNew + 1) % STATES.length;
        morphPill($('#pill-new', root), STATES[stepNew]);
      }
    }
    const s = e.target.closest('[data-save]');
    if (s) setSave($('#save-now-demo', root), s.dataset.save, { kind: 'now' });
    const s2 = e.target.closest('[data-save-new]');
    if (s2) setSave($('#save-new-demo', root), s2.dataset.saveNew);
    const p = e.target.closest('[data-play]');
    if (p) play(p.dataset.play);
  });
  setSave($('#save-now-demo', root), 'saved', { kind: 'now' });
  setSave($('#save-new-demo', root), 'saved');
}

function play(name) {
  const ball = $(`.spr-ball[data-spring="${name}"]`, root);
  const track = ball.parentElement;
  const d = track.clientWidth - 24;
  const at = ball.dataset.at === '1';
  ball.dataset.at = at ? '0' : '1';
  ball.style.transform = at ? 'none' : `translateX(${d}px)`;
  if (M.reduced) return;
  anim(ball, [{ transform: at ? `translateX(${d}px)` : 'none' }, { transform: at ? 'none' : `translateX(${d}px)` }], { spring: name });
}

export function unmount() {
  root = null;
}

export function topInfo() {
  return { name: 'Efniviður', crumbs: [{ label: 'Efniviður' }] };
}

export const note = [
  'Each row puts today beside the proposal. Press and hold the buttons (pointerdown, not click), tab through with the keyboard to see the ring grow, flip the toggles, hover across the toolbars for the warm-up.',
  '"Gormar" shows the three springs as solved, with their measured settle time and overshoot. Play each to feel it; switch speed to 0.2× to watch the curve.',
];

export const scenarios = [];

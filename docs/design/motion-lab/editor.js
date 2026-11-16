// editor.js: the entry editor (#/verk/<id>). The heading follows the title, Skýið saves, the publish
// card morphs through the way to the site, Ljómi marks the proof, history receives the publication,
// "Taka af vef" asks inline, validation finds the empty field, and chosen images fly into the field.

import { M, anim, finished, measure, flip, revealBlock, growHost, shrinkHost, nudge, wait } from './springs.js';
import { ENTRIES, TYPES, STATUS, icon, artSrc, when, fold, escapeHtml } from './data.js';
import { $, $$, visible, pillHTML, morphPill, setSave, ljomi, glowCloud, openMenu, toast } from './ui.js';
import { S, emitState, net } from './state.js';
import { openPicker } from './media.js';

const PUB = {
  none: { label: 'Ekki birt', tone: 'neutral' },
  live: { label: 'Birt á vef', tone: 'ok', icon: 'check', track: ['go', 'go', 'go'] },
  changed: { label: 'Óbirtar breytingar', tone: 'warning', detail: 'Á vefnum er síðasta birta útgáfan. Birtu til að setja breytingarnar þangað.' },
  progress: { label: 'Í birtingu…', tone: 'progress', track: ['now', '', ''] },
  waiting: { label: 'Bíður eftir vefnum', tone: 'progress', track: ['on', 'now', ''] },
  failed: { label: 'Birting á vef mistókst', tone: 'error', detail: 'Kerfisstjóra hefur verið gert viðvart.' },
  invalid: { label: 'Ekki hægt að birta', tone: 'error', detail: 'Lagaðu reitina og birtu aftur.' },
  removed: { label: 'Tekið af vef', tone: 'neutral', detail: 'Færslan sést ekki lengur á þeim síðum vefsins sem voru athugaðar. Eldri afrit geta enn verið til um tíma í skyndiminni vafra, leitarvéla og annarra.' },
};

const UNPUB_Q = 'Viltu taka færsluna af vef? Hún hverfur af vefnum en er áfram hér og þú getur birt hana aftur.';
const REQUIRED_MSG = 'Fylltu út þennan reit til að geta birt.'; // DRAFT: new copy

let E = null; // the entry
let T = null; // its type
let root = null;
let pubKey = 'none';
let busy = false;
let saveTimer = 0;
let saveState = 'saved';
let confirmWaiter = null;
let asking = false;
let cleanup = [];

const slug = (s) =>
  fold(s)
    .text.replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'an-titils';

function pubOf(entry) {
  return entry.status === 'live' ? 'live' : entry.status === 'changed' ? 'changed' : entry.status === 'removed' ? 'removed' : 'none';
}

/* ----------------------------------------------------------------------------- render */

function fieldHTML(f) {
  const v = E[f.key];
  const req = f.required ? '<span class="req" aria-hidden="true">*</span>' : '';
  const err = f.required ? `<p class="err" id="err-${f.key}" hidden>${icon('alert')}<span>${REQUIRED_MSG}</span></p>` : '';
  if (f.kind === 'title') {
    return `<div class="fld" data-field="${f.key}"><label class="lab" for="f-${f.key}">${f.label}${req}</label>
<input class="inp inp-title" id="f-${f.key}" value="${escapeHtml(v)}" autocomplete="off" spellcheck="false" ${f.required ? 'aria-required="true"' : ''} aria-describedby="slug-help err-${f.key}">
<p class="help" id="slug-help">Slóð: <span class="mono slug" id="slug">/${T.key}/${slug(v)}</span></p>${err}</div>`;
  }
  if (f.kind === 'select') {
    const control = M.isNew
      ? `<button type="button" class="sel" id="f-${f.key}" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="lab-${f.key} f-${f.key}" aria-describedby="err-${f.key}">${
          v ? `<span class="sv">${escapeHtml(v)}</span>` : '<span class="sv ph">Veldu…</span>'
        }${icon('chevronDown')}</button>`
      : `<select class="nsel" id="f-${f.key}" aria-labelledby="lab-${f.key}" aria-describedby="err-${f.key}"><option value="">Veldu…</option>${f.options
          .map((o) => `<option${o === v ? ' selected' : ''}>${escapeHtml(o)}</option>`)
          .join('')}</select>`;
    return `<div class="fld" data-field="${f.key}"><span class="lab" id="lab-${f.key}">${f.label}${req}</span>${control}${err}</div>`;
  }
  if (f.kind === 'rich') {
    const tools = [
      ['bold', 'Feitletrað', 'bold'],
      ['italic', 'Skáletrað', 'italic'],
      '|',
      ['heading', 'Fyrirsögn', 'h2'],
      ['bulletList', 'Punktalisti', 'insertUnorderedList'],
      ['orderedList', 'Númeraður listi', 'insertOrderedList'],
      ['quote', 'Tilvitnun', 'blockquote'],
      '|',
      ['link', 'Tengill', 'link'],
    ];
    const bar = tools
      .map((t, i) =>
        t === '|'
          ? '<span class="sep" aria-hidden="true"></span>'
          : `<button type="button" class="icbtn icbtn-sm" data-cmd="${t[2]}" aria-label="${t[1]}" data-tip="${t[1]}" aria-pressed="false" tabindex="${i === 0 ? 0 : -1}">${icon(t[0])}</button>`,
      )
      .join('');
    return `<div class="fld" data-field="${f.key}"><span class="lab" id="lab-${f.key}">${f.label}</span>
<div class="rt-box"><div class="rt-bar" role="toolbar" aria-label="Sniðmótun" aria-controls="f-${f.key}">${bar}</div>
<div class="rt" id="f-${f.key}" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="lab-${f.key}">${v || '<p><br></p>'}</div></div></div>`;
  }
  if (f.kind === 'images') {
    return `<div class="fld" data-field="${f.key}"><span class="lab" id="lab-${f.key}">${f.label}</span>
<div class="imgs" id="imgs" role="list" aria-labelledby="lab-${f.key}">${(v || []).map(thumbHTML).join('')}<button type="button" class="add-tile lift" id="add-img" aria-haspopup="dialog">${icon(
      'plus',
    )}<span>Bæta við úr safni</span></button></div></div>`;
  }
  return `<div class="fld" data-field="${f.key}"><label class="lab" for="f-${f.key}">${f.label}${req}</label>
<input class="inp" id="f-${f.key}" value="${escapeHtml(v)}" autocomplete="off">${f.help ? `<p class="help">${f.help}</p>` : ''}</div>`;
}

function thumbHTML(id) {
  return `<div class="im" role="listitem" data-id="${id}"><img src="${artSrc(id)}" alt="" draggable="false"><button type="button" class="icbtn" data-remove aria-label="Fjarlægja mynd" data-tip="Fjarlægja mynd">${icon(
    'close',
  )}</button></div>`;
}

function trackHTML() {
  return `<div class="track" id="track" aria-hidden="true" hidden>${'<i><b class="f"></b><b class="g"></b><b class="s"></b></i>'.repeat(3)}</div>`;
}

function unpubButton() {
  return `<button type="button" class="btn btn-off" data-unpub="ask" aria-expanded="false">Taka af vef</button>`;
}

function histHTML() {
  if (!E.history.length) return '<p class="hist-empty" id="hist-empty">Færslan hefur ekki verið birt.</p><ol id="hist-list" hidden></ol>';
  return `<ol id="hist-list">${E.history.map((h, i) => histRow(h, i === 0 && E.status !== 'removed')).join('')}</ol>`;
}

function histRow(h, current) {
  return `<li class="hrow"><span class="hrow-t"><span class="mono">${when(h.ago)}</span><span>${h.by === 'me' ? 'af þér' : 'af öðrum ritstjóra'}</span></span>${
    current ? '<span class="tag-go">Á vefnum núna</span>' : ''
  }</li>`;
}

export function render({ type, id }) {
  T = TYPES[type];
  E = ENTRIES.find((x) => x.id === id && x.type === type) || null;
  if (!E) return `<div class="page"><div class="empty">${'<p>Síðan fannst ekki</p>'}<a class="btn btn-line" href="#/${type}">Til baka í lista</a></div></div>`;
  pubKey = pubOf(E);
  const st = PUB[pubKey];
  const published = E.status === 'live' || E.status === 'changed';
  const untitled = !E.title.trim();
  return `<div class="page page-ed">
<a class="back nudge-l" href="#/${type}" id="back">${icon('chevronLeft')}Til baka í lista</a>
<header class="ed-head"><p class="ed-kicker">${T.singular}</p><h1 class="ed-title${untitled ? ' untitled' : ''}" id="ed-title">${escapeHtml(untitled ? 'Án titils' : E.title)}</h1></header>
<div class="ed">
<form class="card sheet" id="sheet" novalidate autocomplete="off" aria-label="${escapeHtml(T.singular)}">${T.fields.map(fieldHTML).join('')}</form>
<div class="rail" id="rail">
<section class="card pub" id="pub" aria-labelledby="pub-h" data-tone="${st.tone}">
<h2 id="pub-h">Birting</h2>
<div class="pub-head">${pillHTML(st, 'id="pub-state" aria-live="polite"')}<div class="pub-save" id="save-b"></div></div>
${trackHTML()}
<ul class="pub-lines" id="pub-lines" hidden></ul>
<p class="pub-detail" id="pub-detail" hidden></p>
<div class="pub-acts" id="pub-acts">
<div class="btns${published ? '' : ' one'}" id="pub-btns"><button type="button" class="btn btn-go" id="publish">Birta<span class="pend" aria-hidden="true"></span></button>${
    published ? `<div class="unpub" id="unpub-in">${unpubButton()}</div>` : ''
  }</div>
<div class="unpub-slot" id="unpub-q-in" hidden></div>
<button type="button" class="btn btn-line nudge-ur" id="preview">Forskoða${icon('arrowUpRight')}</button>
</div>
</section>
<div class="card unpub-out" id="unpub-out"${published ? '' : ' hidden'}><div class="unpub">${unpubButton()}</div><div class="unpub-slot" id="unpub-q-out" hidden></div></div>
<section class="card hist" id="hist" aria-labelledby="hist-h"><h2 id="hist-h">Fyrri birtingar</h2>${histHTML()}</section>
</div>
</div>
</div>`;
}

/* ----------------------------------------------------------------------------- state */

function setTrack(track) {
  const el = $('#track', root);
  if (!el) return;
  if (!track) {
    el.hidden = true;
    return;
  }
  const wasHidden = el.hidden;
  el.hidden = false;
  const segs = $$('i', el);
  if (wasHidden && M.isNew) {
    // A fresh track starts empty so its first segment can fill.
    for (const s of segs) s.className = '';
    el.offsetWidth;
  }
  segs.forEach((s, i) => (s.className = track[i] || ''));
}

function setPub(key, { lines = [], animate = true } = {}) {
  pubKey = key;
  const st = PUB[key];
  const pub = $('#pub', root);
  pub.dataset.tone = st.tone;
  morphPill($('#pub-state', root), st);
  setTrack(st.track);
  const detail = $('#pub-detail', root);
  const ul = $('#pub-lines', root);
  ul.innerHTML = lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('');
  const showLines = lines.length > 0;
  const showDetail = !!st.detail;
  if (showDetail) detail.textContent = st.detail;
  const change = ul.hidden === showLines || detail.hidden === showDetail;
  if (change && animate && M.rich && visible(pub)) {
    const movers = [...$$('.pub-acts', pub), $('#hist', root), $('#unpub-out', root)].filter(Boolean);
    const first = measure(movers);
    const h0 = pub.getBoundingClientRect().height;
    ul.hidden = !showLines;
    detail.hidden = !showDetail;
    const h1 = pub.getBoundingClientRect().height;
    flip(first);
    for (const el of [ul, detail]) if (!el.hidden) anim(el, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 200 });
    if (h1 > h0) growHost(pub, h0, h1);
    else if (h1 < h0) shrinkHost(pub, h0, h1);
  } else {
    ul.hidden = !showLines;
    detail.hidden = !showDetail;
  }
}

function setSaves(state) {
  saveState = state;
  for (const id of ['#save-a', '#save-b']) setSave($(id), state, { onRetry: () => save() });
}

function markDirty() {
  if (!E) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 650 * M.slow);
  E.ago = 0;
  if (busy) return;
  if (E.status === 'live') E.status = 'changed';
  if (pubKey === 'live' || pubKey === 'failed') setPub('changed');
  if (pubKey === 'removed' || pubKey === 'none') {
    /* stays */
  }
  if (pubKey === 'invalid' && !missing().length) setPub(pubOf(E));
}

async function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!E) return true;
  const me = E;
  setSaves('saving');
  await net(700, 2600);
  if (me !== E) return true;
  if (S.scn.saveFail) {
    setSaves('error');
    return false;
  }
  setSaves('saved');
  return true;
}

/* -------------------------------------------------------------------------- validation */

function missing() {
  return T.fields.filter((f) => f.required && !String(E[f.key] || '').trim());
}

function movers(after) {
  const flds = $$('.sheet > .fld', root);
  const i = flds.indexOf(after);
  return [...flds.slice(i + 1), ...$$('.ed .card:not(.sheet)', root).filter(visible)];
}

function showError(key, show) {
  const err = $(`#err-${key}`, root);
  const ctl = $(`#f-${key}`, root);
  if (!err || err.hidden === !show) return;
  ctl?.setAttribute('aria-invalid', String(show));
  if (!show) ctl?.removeAttribute('aria-invalid');
  revealBlock(err, { show, movers: movers(err.closest('.fld')), host: $('#sheet', root) });
}

function invalid(list) {
  for (const f of T.fields) if (f.required) showError(f.key, list.includes(f));
  setPub('invalid', { lines: list.map((f) => f.label) });
  const first = list[0];
  const ctl = $(`#f-${first.key}`, root);
  const fld = ctl.closest('.fld');
  ctl.scrollIntoView({ block: 'center', behavior: M.rich ? 'smooth' : 'auto' });
  ctl.focus({ preventScroll: true });
  nudge(fld);
}

/* ----------------------------------------------------------------------------- publish */

async function publish() {
  const btn = $('#publish', root);
  if (busy) return;
  const miss = missing();
  if (miss.length) {
    invalid(miss);
    return;
  }
  busy = true;
  btn.setAttribute('aria-disabled', 'true');
  btn.setAttribute('data-busy', '');
  // Only a request that is slower than usual shows its wait on the button itself; once the request
  // is through, the pill says what is being waited for.
  const pendTimer = setTimeout(() => btn.setAttribute('data-pending', ''), 1200 * M.slow);
  const me = E;
  if (saveTimer || saveState !== 'saved') {
    const ok = await save();
    if (!ok) {
      clearTimeout(pendTimer);
      btn.removeAttribute('data-pending');
      btn.removeAttribute('aria-disabled');
      btn.removeAttribute('data-busy');
      busy = false;
      return;
    }
  }
  if (me !== E) return;
  setPub('progress');
  await net(900, 2600);
  if (me !== E) return;
  if (S.scn.pubFail) {
    clearTimeout(pendTimer);
    btn.removeAttribute('data-pending');
    btn.removeAttribute('aria-disabled');
    btn.removeAttribute('data-busy');
    busy = false;
    setPub('failed');
    return;
  }
  clearTimeout(pendTimer);
  btn.removeAttribute('data-pending');
  setPub('waiting');
  if (S.scn.hold) {
    S.waiting = true;
    emitState();
    await new Promise((r) => (confirmWaiter = r));
    confirmWaiter = null;
    S.waiting = false;
    emitState();
  } else {
    await net(1300, 3200);
  }
  if (me !== E) return;
  clearTimeout(pendTimer);
  btn.removeAttribute('data-pending');
  btn.removeAttribute('aria-disabled');
  btn.removeAttribute('data-busy');
  confirmed();
  busy = false;
}

/** The site confirmed the change: the pill reaches "Birt á vef", then Ljómi. */
function confirmed() {
  const wasPublished = E.status === 'live' || E.status === 'changed';
  E.status = 'live';
  E.ago = 0;
  setPub('live');
  E.history.unshift({ ago: 0, by: 'me' });
  if (!wasPublished) showUnpublish(true);
  const pub = $('#pub', root);
  setTimeout(() => {
    if (!root) return;
    ljomi(pub, { delay: 0 });
    const pill = $('#pub-state', root);
    if (pill) ljomi(pill, { onGreen: true, delay: 160, radius: 8 });
    const sideGlow = $('.side .wm-glow');
    if (visible($('.side .wm'))) glowCloud(sideGlow);
    for (const slot of ['#save-a', '#save-b']) if (visible($(slot))) glowCloud($(`${slot} .sky-glow`));
    addHistory();
  }, 220 * M.slow);
}

function showUnpublish(show) {
  const btns = $('#pub-btns', root);
  btns.classList.toggle('one', !show);
  if (show && !$('#unpub-in', root)) btns.insertAdjacentHTML('beforeend', `<div class="unpub" id="unpub-in">${unpubButton()}</div>`);
  if (!show) $('#unpub-in', root)?.remove();
  $('#unpub-out', root).hidden = !show;
  if (show && M.rich) {
    const b = $('#unpub-in .btn', root);
    if (visible(b)) anim(b, [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { spring: 'arrive' });
  }
}

function addHistory() {
  const hist = $('#hist', root);
  const list = $('#hist-list', root);
  const emptyP = $('#hist-empty', root);
  const rows = $$('.hrow', list);
  const oldTag = $('.tag-go', list);
  const tagFirst = oldTag && M.rich ? oldTag.getBoundingClientRect() : null;
  const first = measure([...rows, ...$$('.ed .card', root).filter((c) => c !== hist && c.getBoundingClientRect().top > hist.getBoundingClientRect().top)]);
  const h0 = hist.getBoundingClientRect().height;
  const tmp = document.createElement('ol');
  tmp.innerHTML = histRow(E.history[0], !oldTag);
  const li = tmp.firstElementChild;
  if (emptyP) {
    emptyP.remove();
    list.hidden = false;
  }
  list.prepend(li);
  if (oldTag) li.append(oldTag);
  const h1 = hist.getBoundingClientRect().height;
  if (!M.rich) {
    if (M.isNew) anim(li, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 200 });
    return;
  }
  flip(first);
  anim(li, [{ opacity: 0, clipPath: 'inset(0 0 100% 0)' }, { opacity: 1, clipPath: 'inset(0 0 0 0)' }], { spring: 'glide' });
  if (oldTag && tagFirst) {
    const l = oldTag.getBoundingClientRect();
    anim(oldTag, [{ transform: `translate(${tagFirst.left - l.left}px, ${tagFirst.top - l.top}px)` }, { transform: 'none' }], { spring: 'glide' });
  } else {
    const tag = $('.tag-go', li);
    if (tag) anim(tag, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], { spring: 'arrive', delay: 120, fill: 'backwards' });
  }
  growHost(hist, h0, h1);
  capHistory();
}

/** The history shows the six newest publications; an older one leaves quietly at the foot. */
function capHistory() {
  for (const row of $$('#hist-list .hrow', root).slice(6)) {
    if (!M.rich) {
      row.remove();
      continue;
    }
    finished(anim(row, [{ opacity: 1 }, { opacity: 0 }], { spring: 'exit', fill: 'forwards' })).then(() => {
      const hist = root && $('#hist', root);
      const h0 = hist ? hist.getBoundingClientRect().height : 0;
      row.remove();
      if (hist) shrinkHost(hist, h0, hist.getBoundingClientRect().height);
    });
  }
}

/** Replay: the whole way to the site again, from "Óbirtar breytingar" to Ljómi, with no edit. */
async function replay() {
  if (busy || !E) return;
  if (asking) await unask(false);
  if (pubKey !== 'changed') {
    setPub('changed');
    await wait(700);
    if (!root) return;
  }
  publish();
}

/* ---------------------------------------------------------------------------- unpublish */

/** "Taka af vef" asks first: the question opens under the button on a height spring. The button
 *  stays, expanded, so the question grows out of it. Focus goes to "Hætta við". */
async function ask() {
  if (asking) {
    unask();
    return;
  }
  asking = true;
  const inner = innerWidth >= 1024;
  const slot = inner ? $('#unpub-q-in', root) : $('#unpub-q-out', root);
  const host = inner ? $('#pub', root) : $('#unpub-out', root);
  for (const b of $$('[data-unpub=ask]', root)) b.setAttribute('aria-expanded', 'true');
  slot.innerHTML = `<div class="unpub-q" role="group" aria-labelledby="uq"><p id="uq">${UNPUB_Q}</p><div class="btns"><button type="button" class="btn btn-off" data-unpub="yes">Já, taka af vef</button><button type="button" class="btn btn-line" data-unpub="no">Hætta við</button></div></div>`;
  const following = inner ? [$('#preview', root), $('#hist', root)] : [$('#hist', root)];
  const shown = revealBlock(slot, { show: true, movers: following, host });
  $('[data-unpub=no]', slot)?.focus({ preventScroll: true });
  await shown;
}

async function unask(focusBack = true) {
  if (!asking) return;
  asking = false;
  const inner = innerWidth >= 1024;
  const slot = $(inner ? '#unpub-q-in' : '#unpub-q-out', root);
  const following = inner ? [$('#preview', root), $('#hist', root)] : [$('#hist', root)];
  for (const b of $$('[data-unpub=ask]', root)) b.setAttribute('aria-expanded', 'false');
  if (focusBack) $(inner ? '#unpub-in [data-unpub=ask]' : '#unpub-out [data-unpub=ask]', root)?.focus({ preventScroll: true });
  await revealBlock(slot, { show: false, movers: following, host: inner ? $('#pub', root) : $('#unpub-out', root) });
  slot.innerHTML = '';
}

async function unpublish() {
  await unask(false);
  busy = true;
  setPub('progress');
  await net(800, 2400);
  if (!root) return;
  setPub('waiting');
  await net(1000, 2800);
  if (!root) return;
  E.status = 'removed';
  setPub('removed');
  showUnpublish(false);
  const cur = $('#hist-list .tag-go', root);
  if (cur) {
    if (M.rich) finished(anim(cur, [{ opacity: 1 }, { opacity: 0, transform: 'scale(.9)' }], { spring: 'exit', fill: 'forwards' })).then(() => cur.remove());
    else cur.remove();
  }
  busy = false;
  $('#publish', root)?.focus({ preventScroll: true });
}

/* ------------------------------------------------------------------------------ images */

function removeThumb(im) {
  const id = im.dataset.id;
  E.images = E.images.filter((x) => x !== id);
  const box = $('#imgs', root);
  const next = im.nextElementSibling;
  const after = [...box.children].filter((c) => c !== im);
  const done = () => {
    const first = measure(after);
    im.remove();
    flip(first);
    markDirty();
    next?.querySelector('button')?.focus({ preventScroll: true }) || next?.focus?.({ preventScroll: true });
  };
  if (M.rich) finished(anim(im, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.9)' }], { spring: 'exit', fill: 'forwards' })).then(done);
  else done();
}

/** Chosen images fly from the picker's grid into the field (signature 5). */
async function flyIn(ids, rects) {
  const box = $('#imgs', root);
  const add = $('#add-img', root);
  const first = measure([...box.children]);
  const els = ids.map((id) => {
    const t = document.createElement('div');
    t.innerHTML = thumbHTML(id);
    const el = t.firstElementChild;
    box.insertBefore(el, add);
    return el;
  });
  E.images.push(...ids);
  markDirty();
  if (!M.rich) {
    if (M.isNew) els.forEach((el) => anim(el, [{ opacity: 0 }, { opacity: 1 }], { spring: 'ease', duration: 200 }));
    return;
  }
  flip(first);
  for (const el of els) el.style.opacity = '0';
  const fly = $('#fly');
  fly.innerHTML = '';
  if (!fly.matches(':popover-open')) fly.showPopover();
  const jobs = els.map((el, i) => {
    const from = rects[i];
    const to = el.getBoundingClientRect();
    const img = document.createElement('img');
    img.src = artSrc(ids[i]);
    img.alt = '';
    Object.assign(img.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    fly.append(img);
    const a = anim(
      img,
      [
        { transform: 'none', boxShadow: '0 24px 40px -14px rgba(64,54,30,.5)' },
        { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`, boxShadow: '0 1px 2px rgba(64,54,30,.08)' },
      ],
      { spring: 'arrive', delay: i * 45, fill: 'both' },
    );
    return finished(a).then(() => {
      el.style.opacity = '';
      img.remove();
    });
  });
  await Promise.all(jobs);
  fly.hidePopover();
}

/* ------------------------------------------------------------------------------- mount */

function setTitleEverywhere(v) {
  const t = v.trim();
  const h1 = $('#ed-title', root);
  h1.textContent = t || 'Án titils';
  h1.classList.toggle('untitled', !t);
  const crumb = $('#crumb-cur');
  if (crumb) crumb.textContent = t || 'Án titils';
  const name = $('#top-name');
  if (name) name.textContent = t || 'Án titils';
  const s = $('#slug', root);
  if (s) s.textContent = `/${T.key}/${slug(t)}`;
  document.title = `${t || 'Án titils'} | Demo Vefstjórn`;
}

export function mount(el, { focusTitle } = {}) {
  root = el;
  busy = false;
  asking = false;
  saveState = 'saved';
  cleanup = [];
  if (!E) return;
  setSaves('saved');
  setTrack(PUB[pubKey].track);
  if (PUB[pubKey].detail) {
    $('#pub-detail', root).hidden = false;
    $('#pub-detail', root).textContent = PUB[pubKey].detail;
  }

  // Text fields: the value is stored and saved; the title also drives the heading. Typed text is
  // never animated.
  for (const f of T.fields) {
    const ctl = $(`#f-${f.key}`, root);
    if (!ctl) continue;
    if (f.kind === 'title' || f.kind === 'text') {
      ctl.addEventListener('input', () => {
        E[f.key] = ctl.value;
        if (f.kind === 'title') setTitleEverywhere(ctl.value);
        if (f.required && ctl.value.trim()) showError(f.key, false);
        markDirty();
      });
    }
    if (f.kind === 'select') {
      const pick = (v) => {
        E[f.key] = v;
        if (M.isNew) ctl.querySelector('.sv').outerHTML = `<span class="sv">${escapeHtml(v)}</span>`;
        if (v) showError(f.key, false);
        markDirty();
      };
      if (M.isNew) ctl.addEventListener('click', () => openMenu(ctl, { options: f.options, value: E[f.key], onPick: pick, label: f.label }));
      else ctl.addEventListener('change', () => pick(ctl.value));
      ctl.addEventListener('keydown', (e) => {
        if (M.isNew && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault();
          openMenu(ctl, { options: f.options, value: E[f.key], onPick: pick, label: f.label });
        }
      });
    }
    if (f.kind === 'rich') bindRich(ctl, f);
  }

  $('#add-img', root)?.addEventListener('click', (e) => openPicker(e.currentTarget, { onConfirm: flyIn }));
  $('#imgs', root)?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-remove]');
    if (b) removeThumb(b.closest('.im'));
  });

  $('#publish', root).addEventListener('click', publish);
  $('#preview', root).addEventListener('click', async (e) => {
    const b = e.currentTarget;
    const label = b.firstChild;
    label.textContent = 'Opnar forskoðun…';
    await wait(700);
    label.textContent = 'Forskoða';
  });
  root.addEventListener('click', (e) => {
    const u = e.target.closest('[data-unpub]');
    if (!u) return;
    if (u.dataset.unpub === 'ask') ask();
    if (u.dataset.unpub === 'no') unask();
    if (u.dataset.unpub === 'yes') unpublish();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && asking) unask();
  });
  const onKey = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
  };
  addEventListener('keydown', onKey);
  cleanup.push(() => removeEventListener('keydown', onKey));

  S.hooks = {
    replay,
    confirm: () => confirmWaiter?.(),
    clearTitle: () => {
      const t = $('#f-title', root);
      t.value = '';
      E.title = '';
      setTitleEverywhere('');
      markDirty();
    },
  };
  if (focusTitle) requestAnimationFrame(() => root && $('#f-title', root)?.focus());
}

function bindRich(rt, f) {
  const bar = rt.closest('.rt-box').querySelector('.rt-bar');
  const btns = $$('button', bar);
  const sync = () => {
    if (!rt.contains(document.getSelection()?.anchorNode)) return;
    for (const b of btns) {
      const c = b.dataset.cmd;
      let on = false;
      try {
        if (['bold', 'italic', 'insertUnorderedList', 'insertOrderedList'].includes(c)) on = document.queryCommandState(c);
        if (c === 'h2' || c === 'blockquote') on = String(document.queryCommandValue('formatBlock')).toLowerCase() === c;
      } catch {
        /* ignore */
      }
      b.setAttribute('aria-pressed', String(on));
    }
  };
  bar.addEventListener('mousedown', (e) => e.preventDefault());
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    rt.focus();
    const c = b.dataset.cmd;
    if (c === 'h2' || c === 'blockquote') {
      const cur = String(document.queryCommandValue('formatBlock')).toLowerCase();
      document.execCommand('formatBlock', false, cur === c ? 'p' : c);
    } else if (c === 'link') {
      if (!document.getSelection().isCollapsed) document.execCommand('createLink', false, `/${T.key}/`);
    } else document.execCommand(c);
    sync();
    E[f.key] = rt.innerHTML;
    markDirty();
  });
  bar.addEventListener('keydown', (e) => {
    const i = btns.indexOf(document.activeElement);
    if (i < 0) return;
    const j = e.key === 'ArrowRight' ? (i + 1) % btns.length : e.key === 'ArrowLeft' ? (i - 1 + btns.length) % btns.length : null;
    if (j === null) return;
    e.preventDefault();
    btns[i].tabIndex = -1;
    btns[j].tabIndex = 0;
    btns[j].focus();
  });
  rt.addEventListener('input', () => {
    E[f.key] = rt.innerHTML;
    markDirty();
  });
  const onSel = () => sync();
  document.addEventListener('selectionchange', onSel);
  cleanup.push(() => document.removeEventListener('selectionchange', onSel));
}

export function unmount() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = 0;
  }
  for (const fn of cleanup) fn();
  cleanup = [];
  confirmWaiter?.();
  S.waiting = false;
  S.hooks = {};
  root = null;
  E = null;
}

export function topInfo({ type, id }) {
  const t = TYPES[type];
  const e = ENTRIES.find((x) => x.id === id && x.type === type);
  const title = e ? e.title.trim() || 'Án titils' : 'Síðan fannst ekki';
  return { name: title, crumbs: [{ label: t.label, href: `#/${type}` }, { label: title, id: 'crumb-cur' }], saves: true };
}

export const note = [
  '"Replay publish" runs the whole publication again without an edit. Try it at 0.2×: the network waits slow down with the animations.',
  'Type in the title: the heading, the breadcrumb and the slug follow at once. Skýið draws the cloud while saving and closes into a check when saved. Try "Save fails".',
  'Press Birta. The pill travels through Í birtingu… and Bíður eftir vefnum to Birt á vef, the track fills, and Ljómi sweeps the card when the site confirms; the cloud in the sidebar glows. "Fyrri birtingar" receives the new row. Turn on "Hold for the site" to choose the moment.',
  'Try "Empty the title", then Birta: focus moves to the field, it nudges, the message opens on a height spring. Try Taka af vef, and Bæta við úr safni (chosen images fly in). Under 1024 px the panel pins to the bottom.',
];

export const scenarios = ['replay', 'slow', 'saveFail', 'pubFail', 'hold', 'confirm', 'clearTitle'];
export { STATUS };

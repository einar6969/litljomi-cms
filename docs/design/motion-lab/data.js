// data.js: the lab's mock tenant ("Demo"), its entries and images, the icon paths and the cloud.
// Everything is fictional and generic. Images are drawn here as SVG; nothing is downloaded.

/* ------------------------------------------------------------------------------------ icons */

// The production paths from apps/cms/src/ui/Icon.tsx (24 px grid, 1.8 stroke), plus a few new
// ones drawn the same way (marked NEW).
export const ICONS = {
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
  bulletList: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronUp: '<path d="m6 15 6-6 6 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.2 9a3 3 0 0 1 5.6 1c0 2-3 2.5-3 4M12 17h.01"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5L5 20"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  italic: '<path d="M14 5h5M5 19h5M14.5 5 9.5 19"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  orderedList: '<path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  quote: '<path d="M10 7H5v6h4c0 2-1 3-3 4M20 7h-5v6h4c0 2-1 3-3 4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  signOut: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  warning: '<path d="m12 3 10 18H2zM12 10v4M12 17h.01"/>',
  // NEW
  layers: '<path d="m12 3.5 8.5 4.75L12 13 3.5 8.25z"/><path d="m3.5 12.5 8.5 4.75 8.5-4.75"/><path d="m3.5 16.5 8.5 4.75 8.5-4.75" opacity=".55"/>',
  news: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.7-3.6 3.4-6 7-6s6.3 2.4 7 6"/>',
  heading: '<path d="M6 5v14M16 5v14M6 12h10"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  command: '<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>',
  enter: '<path d="M20 5v7a3 3 0 0 1-3 3H5M9 11l-4 4 4 4"/>',
};

export function icon(name, { size = 16, cls = '' } = {}) {
  return `<svg class="ic${size === 20 ? ' ic-20' : ''}${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
}

/* ------------------------------------------------------------------------------- the cloud */

// From apps/cms/src/ui/Wordmark.tsx: the path is copied, never redrawn.
export const CLOUD_D =
  'M791.9 -654.5C689.4 -654.5 595.2 -598.1 546.7 -507.8C512.4 -533.7 470.6 -547.7 427.6 -547.8C318.2 -547.8 229.5 -459.1 229.5 -349.7C229.6 -347.7 229.7 -345.6 229.8 -343.5C224.8 -344.0 219.9 -344.2 214.9 -344.3C121.3 -344.3 45.5 -268.4 45.5 -174.9C45.5 -81.3 121.3 -5.5 214.9 -5.5H1019.3C1112.8 -5.5 1188.7 -81.3 1188.7 -174.9C1188.6 -249.8 1139.3 -315.9 1067.4 -337.2C1069.3 -350.0 1070.4 -363.0 1070.5 -376.0C1070.5 -529.8 945.8 -654.5 791.9 -654.5L791.9 -654.5Z';
export const CLOUD_VIEWBOX = '56 134 400 246';
export const CLOUD_G = 'translate(60.0,360.8) scale(0.3176)';

export function cloud(cls = 'cloud') {
  return `<svg class="${cls}" viewBox="${CLOUD_VIEWBOX}" aria-hidden="true"><g transform="${CLOUD_G}"><path d="${CLOUD_D}"/></g></svg>`;
}

/* -------------------------------------------------------------------------- drawn pictures */

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const P = {
  sky1: '#f5efe4',
  sky2: '#e3eae9',
  sun: '#f3d8b2',
  mount: '#c3ccd0',
  mount2: '#d3d9da',
  hill1: '#cbd8b8',
  hill2: '#b3c69d',
  hill3: '#9cb383',
  tree: '#829d6c',
  tree2: '#6f8a5c',
  treeHi: '#a6bf8e',
  trunk: '#9a8068',
  path: '#efe5cf',
  pathEdge: '#ddcfb1',
  water: '#b5ccd1',
  water2: '#cddedf',
  stone: '#ebe5d8',
  stone2: '#ddd5c5',
  peach: '#efc8a8',
  clay: '#dcae8d',
  wood: '#c6ad8b',
  shade: 'rgba(70, 76, 50, .16)',
};

function tree(x, y, r, rand, plan = false) {
  if (plan) {
    return `<circle cx="${x + r * 0.28}" cy="${y + r * 0.32}" r="${r}" fill="${P.shade}"/>
<circle cx="${x}" cy="${y}" r="${r}" fill="${rand() > 0.5 ? P.tree : P.tree2}"/>
<circle cx="${x - r * 0.28}" cy="${y - r * 0.3}" r="${r * 0.52}" fill="${P.treeHi}" opacity=".7"/>`;
  }
  const h = r * 1.4;
  return `<rect x="${x - 1.2}" y="${y - 2}" width="2.4" height="${h * 0.55}" rx="1" fill="${P.trunk}"/>
<circle cx="${x}" cy="${y - h * 0.25}" r="${r}" fill="${rand() > 0.5 ? P.tree : P.tree2}"/>
<circle cx="${x - r * 0.3}" cy="${y - h * 0.25 - r * 0.32}" r="${r * 0.5}" fill="${P.treeHi}" opacity=".75"/>`;
}

function skyDefs(rand) {
  const warm = rand() > 0.5;
  return `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${warm ? '#f6ecdc' : P.sky1}"/><stop offset="1" stop-color="${warm ? '#e9ece6' : P.sky2}"/></linearGradient></defs>
<rect width="320" height="200" fill="url(#s)"/>`;
}

function mountains(rand, y = 104) {
  const a = y - 10 - rand() * 8;
  return `<path d="M0 ${y} L26 ${a + 4} L64 ${a} L96 ${a + 3} L132 ${a - 2} L168 ${a + 6} L196 ${y - 4} L232 ${a + 8} L270 ${a + 2} L320 ${y - 2} V200 H0Z" fill="${P.mount}"/>
<path d="M0 ${y + 4} L60 ${y - 2} L130 ${y + 2} L210 ${y - 3} L320 ${y + 2} V200 H0Z" fill="${P.mount2}"/>`;
}

function vista(seed) {
  const r = rng(seed);
  const sx = 60 + r() * 200;
  let s = skyDefs(r) + `<circle cx="${sx}" cy="${44 + r() * 14}" r="${15 + r() * 6}" fill="${P.sun}" opacity=".85"/>`;
  s += mountains(r, 108);
  s += `<path d="M0 132 C 60 ${112 + r() * 8}, 120 ${126 + r() * 6}, 180 ${116 + r() * 6} S 280 110, 320 122 V200 H0Z" fill="${P.hill1}"/>`;
  s += `<path d="M0 152 C 80 ${130 + r() * 10}, 160 152, 240 ${136 + r() * 8} S 300 136, 320 140 V200H0Z" fill="${P.hill2}"/>`;
  const px = 150 + r() * 30;
  s += `<path d="M${px - 30} 200 C ${px - 8} 172, ${px + 54} 164, ${px + 30} 146 C ${px + 20} 138, ${px + 32} 132, ${px + 38} 128 L ${px + 42} 128 C ${px + 38} 132, ${px + 30} 138, ${px + 38} 146 C ${px + 66} 166, ${px + 14} 180, ${px + 22} 200 Z" fill="${P.path}"/>`;
  s += `<path d="M0 178 C 90 162, 200 182, 320 164 V200 H0Z" fill="${P.hill3}" opacity=".9"/>`;
  const n = 5 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const x = 16 + r() * 288;
    if (Math.abs(x - px - 10) < 30) continue;
    const y = 150 + r() * 34;
    s += tree(x, y, 7 + r() * 7, r);
  }
  s += `<rect x="${px + 52}" y="170" width="18" height="3" rx="1.5" fill="${P.wood}"/><rect x="${px + 54}" y="173" width="2" height="5" fill="${P.wood}"/><rect x="${px + 66}" y="173" width="2" height="5" fill="${P.wood}"/>`;
  return s;
}

function plan(seed) {
  const r = rng(seed);
  let s = `<rect width="320" height="200" fill="${P.stone}"/>`;
  for (let x = 0; x < 320; x += 16) s += `<path d="M${x} 0V200" stroke="${P.stone2}" stroke-width=".6"/>`;
  for (let y = 0; y < 200; y += 16) s += `<path d="M0 ${y}H320" stroke="${P.stone2}" stroke-width=".6"/>`;
  s += `<path d="M-10 ${40 + r() * 30} C 80 ${10 + r() * 30}, 150 ${110 + r() * 20}, 330 ${60 + r() * 40} V-10 H-10Z" fill="${P.hill1}"/>`;
  s += `<path d="M-10 210 C 60 ${140 + r() * 20}, 180 ${170 + r() * 10}, 330 ${130 + r() * 20} V210Z" fill="${P.hill2}"/>`;
  if (r() > 0.4) s += `<ellipse cx="${200 + r() * 60}" cy="${92 + r() * 20}" rx="${36 + r() * 10}" ry="${20 + r() * 6}" fill="${P.water}"/><ellipse cx="${206 + r() * 50}" cy="${90 + r() * 16}" rx="18" ry="8" fill="${P.water2}" opacity=".8"/>`;
  s += `<path d="M-10 ${120 + r() * 20} C 70 ${90 + r() * 20}, 150 ${140 + r() * 10}, 330 ${100 + r() * 20}" stroke="${P.path}" stroke-width="14" fill="none" stroke-linecap="round"/>`;
  s += `<path d="M${90 + r() * 60} -10 C ${110 + r() * 40} 70, ${80 + r() * 40} 130, ${120 + r() * 50} 210" stroke="${P.path}" stroke-width="9" fill="none"/>`;
  for (let i = 0; i < 3; i++) {
    const bx = 30 + r() * 250;
    const by = 30 + r() * 140;
    s += `<rect x="${bx}" y="${by}" width="16" height="5" rx="1.5" fill="${P.wood}" transform="rotate(${Math.round(r() * 50 - 25)} ${bx + 8} ${by + 2.5})"/>`;
  }
  const n = 9 + Math.floor(r() * 6);
  for (let i = 0; i < n; i++) s += tree(14 + r() * 292, 14 + r() * 172, 8 + r() * 9, r, true);
  return s;
}

function play(seed) {
  const r = rng(seed);
  let s = `<rect width="320" height="200" fill="${P.hill1}"/>`;
  s += `<path d="M-10 ${60 + r() * 20} C 90 ${30 + r() * 20}, 200 ${90 + r() * 20}, 330 ${50 + r() * 20}" stroke="${P.path}" stroke-width="16" fill="none"/>`;
  s += `<circle cx="${90 + r() * 30}" cy="${120 + r() * 20}" r="${42 + r() * 8}" fill="${P.peach}"/><circle cx="${100 + r() * 20}" cy="${124 + r() * 10}" r="20" fill="${P.clay}" opacity=".55"/>`;
  s += `<circle cx="${220 + r() * 30}" cy="${130 + r() * 20}" r="${34 + r() * 6}" fill="#c9dcc0"/><circle cx="${226 + r() * 20}" cy="${128 + r() * 10}" r="14" fill="${P.hill2}"/>`;
  s += `<rect x="${170 + r() * 20}" y="${36 + r() * 10}" width="54" height="40" rx="6" fill="#f1e3c4"/><rect x="${176 + r() * 20}" y="${44 + r() * 6}" width="10" height="10" rx="2" fill="${P.wood}" opacity=".7"/>`;
  s += `<path d="M${60 + r() * 20} 30 h40 M${66 + r() * 10} 30 v18 M${94 + r() * 10} 30 v18" stroke="${P.wood}" stroke-width="3" stroke-linecap="round"/>`;
  const n = 7 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const edge = r() > 0.5;
    s += tree(edge ? (r() > 0.5 ? 10 + r() * 30 : 280 + r() * 30) : 10 + r() * 300, edge ? 10 + r() * 180 : r() > 0.5 ? 8 + r() * 20 : 178 + r() * 16, 9 + r() * 7, r, true);
  }
  return s;
}

function coast(seed) {
  const r = rng(seed);
  let s = skyDefs(r) + `<circle cx="${40 + r() * 240}" cy="${40 + r() * 10}" r="16" fill="${P.sun}" opacity=".8"/>`;
  s += mountains(r, 96);
  s += `<rect x="0" y="104" width="320" height="40" fill="${P.water}"/>`;
  for (let i = 0; i < 6; i++) s += `<path d="M${r() * 280} ${110 + i * 5.5} h${20 + r() * 40}" stroke="${P.water2}" stroke-width="1.6" stroke-linecap="round"/>`;
  s += `<path d="M0 140 C 80 ${128 + r() * 8}, 200 ${146 + r() * 6}, 320 ${132 + r() * 8} V200 H0Z" fill="${P.path}"/>`;
  s += `<path d="M0 166 C 90 ${152 + r() * 8}, 210 ${172 + r() * 6}, 320 ${158 + r() * 6} V200 H0Z" fill="${P.hill2}"/>`;
  const bx = 70 + r() * 120;
  s += `<path d="M${bx} 200 L ${bx + 50} 142 L ${bx + 70} 142 L ${bx + 46} 200 Z" fill="${P.wood}"/>`;
  for (let i = 0; i < 9; i++) {
    const t = i / 9;
    const y = 200 - t * 58;
    const x0 = bx + t * 50;
    const x1 = bx + 46 + t * 24;
    s += `<path d="M${x0} ${y} L${x1} ${y}" stroke="#b39a78" stroke-width=".8"/>`;
  }
  for (let i = 0; i < 14; i++) {
    const x = r() * 320;
    const y = 168 + r() * 30;
    s += `<path d="M${x} ${y} l-2 -7 M${x} ${y} l1 -8 M${x} ${y} l3 -6" stroke="${P.hill3}" stroke-width="1.2" stroke-linecap="round"/>`;
  }
  return s;
}

function roof(seed) {
  const r = rng(seed);
  let s = skyDefs(r);
  let x = -10;
  while (x < 330) {
    const w = 24 + r() * 40;
    const h = 30 + r() * 60;
    s += `<rect x="${x}" y="${120 - h}" width="${w}" height="${h + 10}" fill="${r() > 0.5 ? '#dcd6cb' : '#d0c9bc'}"/>`;
    for (let wy = 128 - h; wy < 116; wy += 10) s += `<rect x="${x + 5}" y="${wy}" width="${w - 10}" height="3" fill="#e9e4da" opacity=".7"/>`;
    x += w + 2;
  }
  s += `<rect x="0" y="122" width="320" height="78" fill="#cdbfa8"/>`;
  for (let i = 0; i < 12; i++) s += `<path d="M0 ${128 + i * 6} H320" stroke="#c2b39b" stroke-width=".8"/>`;
  for (let i = 0; i < 4; i++) {
    const px = 14 + i * 78 + r() * 10;
    s += `<rect x="${px}" y="146" width="60" height="22" rx="3" fill="${P.wood}"/>`;
    for (let k = 0; k < 4; k++) s += `<circle cx="${px + 8 + k * 15}" cy="${142 - r() * 4}" r="${7 + r() * 4}" fill="${k % 2 ? P.tree : P.hill2}"/>`;
  }
  return s;
}

const KINDS = { vista, plan, play, coast, roof };

function svg(kind, seed) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice">${KINDS[kind](seed)}</svg>`;
}

const SRC_CACHE = new Map();
export function artSrc(id) {
  if (SRC_CACHE.has(id)) return SRC_CACHE.get(id);
  const a = ART.find((x) => x.id === id);
  if (!a) return '';
  if (a.src) return a.src;
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(a.kind, a.seed))}`;
  SRC_CACHE.set(id, src);
  return src;
}

export const ART = [
  ['a1', 'vista', 11, 'gardur-strandgata-01.jpg', '2400×1600', '1,2 MB'],
  ['a2', 'plan', 12, 'gardur-strandgata-02.jpg', '2400×1600', '0,9 MB'],
  ['a3', 'play', 13, 'leiksvaedi-laugardal-01.jpg', '3000×2000', '1,8 MB'],
  ['a4', 'vista', 24, 'leiksvaedi-laugardal-02.jpg', '2400×1600', '1,1 MB'],
  ['a5', 'plan', 25, 'torg-hafnarbakki.jpg', '2048×1365', '0,7 MB'],
  ['a6', 'coast', 16, 'strandstigur-01.jpg', '2400×1600', '1,4 MB'],
  ['a7', 'roof', 17, 'thakgardur-granda.jpg', '2400×1600', '1,0 MB'],
  ['a8', 'play', 38, 'skolalod-vesturbaejar.jpg', '3000×2000', '2,1 MB'],
  ['a9', 'vista', 19, 'stigur-ellidaar.jpg', '2400×1600', '1,3 MB'],
  ['a10', 'plan', 40, 'hverfisgardur-hlidum.jpg', '2048×1365', '0,6 MB'],
  ['a11', 'coast', 41, 'raudavatn-utivist.jpg', '2400×1600', '1,2 MB'],
  ['a12', 'plan', 52, 'sundlaugargardur.jpg', '2400×1600', '0,8 MB'],
  ['a13', 'vista', 63, 'skjolbelti-ulfarsfell.jpg', '2400×1600', '1,0 MB'],
  ['a14', 'coast', 74, 'bryggjuhverfi-01.jpg', '3000×2000', '1,9 MB'],
  ['a15', 'roof', 85, 'thakgardur-02.jpg', '2400×1600', '1,1 MB'],
  ['a16', 'play', 96, 'leikskolalod-grafarholti.jpg', '2400×1600', '1,5 MB'],
].map(([id, kind, seed, name, dims, size]) => ({ id, kind, seed, name, dims, size, used: !['a13', 'a15'].includes(id) }));

/* ------------------------------------------------------------------------------- the times */

const MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'maí', 'jún.', 'júl.', 'ágú.', 'sep.', 'okt.', 'nóv.', 'des.'];
const pad = (n) => String(n).padStart(2, '0');

/** "í dag, 14:05", "í gær, 16:40" or "12. nóv., 15:20", from minutes before now. */
export function when(minutesAgo) {
  const now = new Date();
  const d = new Date(now.getTime() - minutesAgo * 60000);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `í dag, ${hm}`;
  if (diff === 1) return `í gær, ${hm}`;
  return `${d.getDate()}. ${MONTHS[d.getMonth()]}, ${hm}`;
}

/* -------------------------------------------------------------------------- the content */

export const TENANT = { name: 'Demo', domain: 'demo.example' };

export const TYPES = {
  verk: {
    key: 'verk',
    label: 'Verk',
    singular: 'Verk',
    icon: 'layers',
    fields: [
      { key: 'title', kind: 'title', label: 'Titill', required: true },
      { key: 'category', kind: 'select', label: 'Flokkur', required: true, options: ['Almenningsrými', 'Garðar', 'Leiksvæði', 'Skólalóðir', 'Stígar og útivist', 'Skipulag'] },
      { key: 'body', kind: 'rich', label: 'Lýsing' },
      { key: 'images', kind: 'images', label: 'Myndir' },
      { key: 'location', kind: 'text', label: 'Staðsetning', help: 'Til dæmis gata og bær.' },
    ],
  },
  frettir: {
    key: 'frettir',
    label: 'Fréttir',
    singular: 'Frétt',
    icon: 'news',
    fields: [
      { key: 'title', kind: 'title', label: 'Titill', required: true },
      { key: 'category', kind: 'select', label: 'Flokkur', required: true, options: ['Frétt', 'Verkefnapistill'] },
      { key: 'body', kind: 'rich', label: 'Texti' },
      { key: 'images', kind: 'images', label: 'Myndir' },
    ],
  },
  starfsfolk: {
    key: 'starfsfolk',
    label: 'Starfsfólk',
    singular: 'Starfsmaður',
    icon: 'user',
    fields: [
      { key: 'title', kind: 'title', label: 'Nafn', required: true },
      { key: 'role', kind: 'text', label: 'Starfsheiti' },
      { key: 'email', kind: 'text', label: 'Netfang' },
      { key: 'images', kind: 'images', label: 'Mynd' },
    ],
  },
};

const p = (...xs) => xs.map((x) => `<p>${x}</p>`).join('');

let seq = 0;
function entry(type, title, status, ago, extra = {}) {
  seq += 1;
  const hist = status === 'draft' ? [] : [{ ago: ago + (status === 'changed' ? 380 : 0), by: 'me' }, { ago: ago + 9000, by: 'other' }, { ago: ago + 21000, by: 'me' }];
  return { id: String(seq), type, title, status, ago, category: '', body: '', images: [], location: '', role: '', email: '', history: hist, ...extra };
}

export const ENTRIES = [
  entry('verk', 'Garður við Strandgötu', 'live', 47, {
    category: 'Garðar',
    location: 'Strandgata, Hafnarfirði',
    images: ['a1', 'a2', 'a6'],
    body: p(
      'Skjólgott dvalarsvæði við sjávarsíðuna, með gróðri sem þolir seltu og vind. Hlaðnir veggir úr grjóti af svæðinu mynda skjól og setstalla.',
      'Göngustígur tengir garðinn við strandstíginn og leiðir gesti niður að fjörunni.',
    ),
  }),
  entry('verk', 'Leiksvæði í Laugardal', 'changed', 190, {
    category: 'Leiksvæði',
    location: 'Laugardalur, Reykjavík',
    images: ['a3', 'a4'],
    body: p('Leiksvæði fyrir alla aldurshópa, þar sem landslagið sjálft er leiktækið: hólar, laut og sandsvæði.'),
  }),
  entry('verk', 'Torg við Hafnarbakka', 'live', 1290, { category: 'Almenningsrými', location: 'Hafnarbakki', images: ['a5'], body: p('Opið torg með setsvæðum og trjágróðri.') }),
  entry('verk', 'Skólalóð Vesturbæjar', 'draft', 1710, { location: 'Vesturbær', images: ['a8'], body: p('Endurhönnun skólalóðar með betri tengingu við nærliggjandi garð.') }),
  entry('verk', 'Göngustígur við Elliðaár', 'live', 6200, { category: 'Stígar og útivist', images: ['a9'] }),
  entry('verk', 'Þakgarður á Granda', 'live', 9100, { category: 'Garðar', images: ['a7'] }),
  entry('verk', 'Leikskólalóð í Grafarholti', 'changed', 13900, { category: 'Skólalóðir', images: ['a16'] }),
  entry('verk', 'Útivistarsvæði við Rauðavatn', 'live', 19800, { category: 'Stígar og útivist', images: ['a11'] }),
  entry('verk', 'Hverfisgarður í Hlíðum', 'draft', 26000, { category: 'Garðar', images: ['a10'] }),
  entry('verk', 'Bryggjuhverfi, opin svæði', 'live', 36000, { category: 'Skipulag', images: ['a14'] }),
  entry('verk', 'Sundlaugargarður í Breiðholti', 'live', 46000, { category: 'Almenningsrými', images: ['a12'] }),
  entry('verk', 'Skjólbelti við Úlfarsfell', 'draft', 61000, { category: 'Skipulag' }),
  entry('frettir', 'Nýr vefur kominn í loftið', 'live', 2900, { category: 'Frétt', images: ['a6'], body: p('Nýr vefur er kominn í loftið.') }),
  entry('frettir', 'Hönnunarsamkeppni um Hafnartorg', 'live', 8800, { category: 'Frétt', images: ['a5'] }),
  entry('frettir', 'Leiksvæðið í Laugardal opnar í vor', 'live', 15000, { category: 'Verkefnapistill', images: ['a3'] }),
  entry('frettir', 'Vorhreinsun í hverfinu', 'draft', 22000, { category: 'Frétt' }),
  entry('frettir', 'Opið hús í desember', 'live', 31000, { category: 'Frétt' }),
  entry('frettir', 'Jólakveðja', 'draft', 52000, { category: 'Frétt' }),
  entry('starfsfolk', 'Anna Sigurðardóttir', 'live', 4000, { role: 'Landslagsarkitekt', email: 'anna@demo.example' }),
  entry('starfsfolk', 'Jón Pétursson', 'live', 12000, { role: 'Verkefnastjóri', email: 'jon@demo.example' }),
  entry('starfsfolk', 'Hildur Magnúsdóttir', 'live', 18000, { role: 'Landslagsarkitekt', email: 'hildur@demo.example' }),
  entry('starfsfolk', 'Ari Þórsson', 'draft', 25000, { role: 'Teiknari' }),
  entry('starfsfolk', 'Sólveig Haraldsdóttir', 'live', 40000, { role: 'Skrifstofustjóri', email: 'solveig@demo.example' }),
];

export const STATUS = {
  live: { label: 'Birt', tone: 'ok' },
  changed: { label: 'Óbirtar breytingar', tone: 'warning' },
  draft: { label: 'Uppkast', tone: 'hollow' },
  removed: { label: 'Tekið af vef', tone: 'hollow' },
};

/** Icelandic number agreement: singular when n ends in 1 but not in 11 ("21 færsla"). */
export const pl = (n, one, many) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : many}`;

export const PAGES = [
  { key: 'yfirlit', label: 'Yfirlit', hash: '#/', icon: 'grid' },
  { key: 'verk', label: 'Verk', hash: '#/verk', icon: 'layers' },
  { key: 'frettir', label: 'Fréttir', hash: '#/frettir', icon: 'news' },
  { key: 'starfsfolk', label: 'Starfsfólk', hash: '#/starfsfolk', icon: 'user' },
  { key: 'myndasafn', label: 'Myndasafn', hash: '#/myndasafn', icon: 'image' },
];

/** Icelandic-aware folding for search: "gardur" finds "Garður". Returns the folded text and, for
 *  each folded character, the index of the original character it came from. */
const FOLD = { ð: 'd', þ: 'th', æ: 'ae', ö: 'o', á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ý: 'y' };
export function fold(s) {
  let out = '';
  const map = [];
  [...s].forEach((ch, i) => {
    const lower = ch.toLowerCase();
    const f = FOLD[lower] ?? lower.normalize('NFD').replace(/[̀-ͯ]/g, '');
    for (const c of f) {
      out += c;
      map.push(i);
    }
  });
  return { text: out, map };
}

/** The title with every match of `q` wrapped in <mark>, or null when it does not match. */
export function highlight(title, q) {
  const query = fold(q.trim()).text;
  const esc = (x) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  if (!query) return esc(title);
  const { text, map } = fold(title);
  const at = text.indexOf(query);
  if (at < 0) return null;
  const chars = [...title];
  const start = map[at];
  const end = map[at + query.length - 1] + 1;
  return `${esc(chars.slice(0, start).join(''))}<mark>${esc(chars.slice(start, end).join(''))}</mark>${esc(chars.slice(end).join(''))}`;
}

export const escapeHtml = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const ICONS = {
  cursor: '<path d="m5 3 14 8-6 1.5L10 19z"/>',
  frame: '<path d="M6 3v18M18 3v18M3 6h18M3 18h18"/>',
  pen: '<path d="m12 19 7-7-4-4-7 7-1 5z"/><path d="m14 6 4-4 4 4-4 4z"/>',
  type: '<path d="M4 6V4h16v2M12 4v16M8 20h8"/>',
  square: '<rect x="4" y="4" width="16" height="16" rx="2"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-4.5-4.5L7 20"/>',
  undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 6 6v1"/>',
  redo: '<path d="m15 7 5 5-5 5"/><path d="M20 12h-9a6 6 0 0 0-6 6v1"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
  download: '<path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M4 19h16"/>',
  upload: '<path d="M12 16V4m0 0 4 4m-4-4L8 8"/><path d="M4 19h16"/>',
  layout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M9 12h12"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  'list-ordered': '<path d="M10 6h10M10 12h10M10 18h10M4 5h2v4M4 15h2l-2 3h2"/>',
  tag: '<path d="M3 12V4h8l10 10-7 7z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  'file-text': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  'check-square': '<path d="M9 12l2 2 4-4"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  quote: '<path d="M9 6H6a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h3v3a4 4 0 0 1-4 4M20 6h-3a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h3v3a4 4 0 0 1-4 4"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13 5l-2 14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  'more-h': '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  'more-v': '<circle cx="12" cy="5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="19" r="1.3"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 1.8"/>',
  trash: '<path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  filter: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
  sort: '<path d="M8 5v14M5 16l3 3 3-3M16 19V5M13 8l3-3 3 3"/>',
  pin: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v7"/>',
  bold: '<path d="M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z"/>',
  italic: '<path d="M10 4h8M6 20h8M14 4 10 20"/>',
  underline: '<path d="M7 4v6a5 5 0 0 0 10 0V4M5 21h14"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.2a3.5 3.5 0 0 1 0 6.6M18 14.4a6.5 6.5 0 0 1 3.5 5.6"/>',
  zap: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9 20v-6h6v6"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  message: '<path d="M21 12a8 8 0 0 1-8 8H4l2-3.5A8 8 0 1 1 21 12z"/>',
  heart: '<path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9z"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
  external: '<path d="M14 4h6v6M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  cloud: '<path d="M7 18a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.5 1.5A3.5 3.5 0 0 1 17 18z"/>',
  globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4a13 13 0 0 1 0 16M12 4a13 13 0 0 0 0 16"/>',
  shield: '<path d="M12 3 20 6v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 12h18"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  coffee: '<path d="M4 8h13v7a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/><path d="M17 10h2a3 3 0 0 1 0 6h-2M4 21h14"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h6v17H6a2 2 0 0 0-2 2z"/><path d="M20 5a2 2 0 0 0-2-2h-6v17h6a2 2 0 0 1 2 2z"/>',
  map: '<path d="m9 4 6 3 6-3v13l-6 3-6-3-6 3V7z"/><path d="M9 4v13M15 7v13"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  phone: '<path d="M6 3h4l2 5-3 2a11 11 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z"/>',
  gift: '<rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v8h14v-8M12 8v13"/><path d="M12 8S10.5 3 7.5 3a2.5 2.5 0 0 0 0 5M12 8s1.5-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  smile: '<circle cx="12" cy="12" r="8"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><circle cx="9" cy="9.5" r=".8" fill="currentColor" stroke="none"/><circle cx="15" cy="9.5" r=".8" fill="currentColor" stroke="none"/>',
  lock: '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2 12h2M20 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>'
};

/* sprite */
const sprite = document.getElementById('sprite');
sprite.innerHTML = Object.entries(ICONS).map(([name, body]) =>
  `<symbol id="i-${name}" viewBox="0 0 24 24">${body}</symbol>`).join('');

/* icon library */
const grid = document.getElementById('iconGrid');
grid.innerHTML = Object.keys(ICONS).map(name =>
  `<button class="icon-cell" draggable="true" data-icon="${name}" title="${name}"><svg><use href="#i-${name}"/></svg></button>`
).join('');

const iconNames = Object.keys(ICONS);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const artboard = $('#artboard');
const wrap = $('#artboardWrap');
const stage = $('#stage');
let docBody = $('#docBody');
const toastEl = $('#toast');

let selected = null;
let scale = 1;
let history = [];
let hIndex = -1;
let restoring = false;

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => toastEl.classList.remove('on'), 1500);
}

/* ---------- history ---------- */
function snapshot() {
  const clone = artboard.cloneNode(true);
  clone.querySelectorAll('.is-sel').forEach(n => n.classList.remove('is-sel'));
  return clone.innerHTML;
}
function pushHistory() {
  if (restoring) return;
  const s = snapshot();
  if (history[hIndex] === s) return;
  history = history.slice(0, hIndex + 1);
  history.push(s);
  if (history.length > 30) history.shift();
  hIndex = history.length - 1;
}
function restore() {
  restoring = true;
  artboard.innerHTML = history[hIndex];
  restoring = false;
  docBody = $('#docBody');
  selected = null;
  selectElement(artboard, false);
}
function undo() {
  if (hIndex <= 0) return;
  hIndex--;
  restore();
  toast('已撤销');
}
function redo() {
  if (hIndex >= history.length - 1) return;
  hIndex++;
  restore();
  toast('已重做');
}

/* ---------- selection ---------- */
function pathOf(el) {
  const parts = [];
  let n = el;
  while (n && n !== artboard) {
    if (n.dataset && n.dataset.name) parts.unshift(n.dataset.name);
    n = n.parentElement;
  }
  parts.unshift('笔记界面');
  return parts.join(' / ');
}

function selectElement(el, mark = true) {
  if (!el) return;
  $$('.is-sel', artboard).forEach(n => n.classList.remove('is-sel'));
  selected = el;
  if (mark) el.classList.add('is-sel');
  updateInspector();
}

const nameOf = el => el === artboard ? '画板' : (el.dataset.name || '元素');

function updateInspector() {
  if (!selected) return;
  const el = selected;
  const cs = getComputedStyle(el);
  $('#selName').textContent = nameOf(el);
  $('#selPath').textContent = pathOf(el);

  const fixed = el === artboard;
  const isSvg = el instanceof SVGElement;
  $('#fWidth').value = isSvg ? Math.round(parseFloat(cs.width) || 22) : Math.round(el.offsetWidth);
  $('#fHeight').value = isSvg ? Math.round(parseFloat(cs.height) || 22) : Math.round(el.offsetHeight);
  $('#fX').value = isSvg ? Math.round(parseFloat(el.style.left) || 0) : Math.round(el.offsetLeft);
  $('#fY').value = isSvg ? Math.round(parseFloat(el.style.top) || 0) : Math.round(el.offsetTop);
  [$('#fWidth'), $('#fHeight'), $('#fX'), $('#fY')].forEach(i => i.disabled = fixed);

  const r = Math.round(parseFloat(cs.borderTopLeftRadius) || 0);
  $('#radiusRange').value = Math.min(24, r);
  $('#radiusVal').textContent = r;

  $('#fFont').value = Math.round(parseFloat(cs.fontSize) || 13);
  $('#fWeight').value = String(Math.round(parseFloat(cs.fontWeight) / 100) * 100);
  $('#opacityRange').value = Math.round((parseFloat(cs.opacity) || 1) * 100);
  $('#opacityVal').textContent = Math.round((parseFloat(cs.opacity) || 1) * 100) + '%';

  $$('.sw', $('#fillSwatches')).forEach(b => b.classList.remove('is-on'));
  $$('.sw', $('#textSwatches')).forEach(b => b.classList.remove('is-on'));

  $$('#layerList .layer-row').forEach(row => {
    const id = row.dataset.target;
    row.classList.toggle('is-on', id === el.id || id === el.dataset.id);
  });
}

function applyStyle(prop, value, keepHistory) {
  if (!selected) return;
  if (selected === artboard && (prop === 'width' || prop === 'height')) return;
  selected.style[prop] = value;
  if (keepHistory) pushHistory();
}

/* ---------- swatches ---------- */
const FILLS = ['#ffffff', '#f7f7f4', '#efefea', '#17171a', '#1f6feb', '#3aa274', '#d29a3a', '#d2697a'];
const TEXTS = ['#17171a', '#3d3d39', '#6d6d65', '#8a8a83', '#1f6feb', '#3aa274', '#d29a3a', '#d2697a'];

$('#fillSwatches').innerHTML = FILLS.map(c =>
  `<button class="sw" data-color="${c}" style="background:${c}" title="${c}"></button>`).join('');
$('#textSwatches').innerHTML = TEXTS.map(c =>
  `<button class="sw" data-color="${c}" style="background:${c}" title="${c}"></button>`).join('');

$('#fillSwatches').addEventListener('click', e => {
  const b = e.target.closest('.sw'); if (!b) return;
  applyStyle('backgroundColor', b.dataset.color);
  $$('.sw', $('#fillSwatches')).forEach(n => n.classList.remove('is-on'));
  b.classList.add('is-on');
  pushHistory();
});
$('#textSwatches').addEventListener('click', e => {
  const b = e.target.closest('.sw'); if (!b) return;
  applyStyle('color', b.dataset.color);
  $$('.sw', $('#textSwatches')).forEach(n => n.classList.remove('is-on'));
  b.classList.add('is-on');
  pushHistory();
});

/* ---------- inspector fields ---------- */
$('#radiusRange').addEventListener('input', e => {
  const v = e.target.value;
  $('#radiusVal').textContent = v;
  applyStyle('borderRadius', v + 'px');
});
$('#radiusRange').addEventListener('change', () => pushHistory());

$('#opacityRange').addEventListener('input', e => {
  const v = e.target.value;
  $('#opacityVal').textContent = v + '%';
  applyStyle('opacity', v / 100);
});
$('#opacityRange').addEventListener('change', () => pushHistory());

$('#fWidth').addEventListener('change', e => { applyStyle('width', e.target.value + 'px'); pushHistory(); });
$('#fHeight').addEventListener('change', e => { applyStyle('height', e.target.value + 'px'); pushHistory(); });
$('#fX').addEventListener('change', e => {
  if (!(selected instanceof SVGElement)) applyStyle('position', 'relative');
  applyStyle('left', e.target.value + 'px');
  pushHistory();
});
$('#fY').addEventListener('change', e => {
  if (!(selected instanceof SVGElement) && (!selected.style.position || selected.style.position === 'static')) {
    applyStyle('position', 'relative');
  }
  applyStyle('top', e.target.value + 'px');
  pushHistory();
});
$('#fFont').addEventListener('change', e => { applyStyle('fontSize', e.target.value + 'px'); pushHistory(); });
$('#fWeight').addEventListener('change', e => { applyStyle('fontWeight', e.target.value); pushHistory(); });

$('#delBtn').addEventListener('click', () => {
  if (!selected || selected === artboard) { toast('该图层不可删除'); return; }
  if (selected.dataset.removable || selected.classList.contains('placed')) {
    const el = selected;
    pushHistory();
    el.remove();
    selectElement(artboard);
    toast('已删除');
  } else {
    toast('该图层不可删除');
  }
});

/* ---------- layer list ---------- */
$('#layerList').addEventListener('click', e => {
  const row = e.target.closest('.layer-row'); if (!row) return;
  const el = document.getElementById(row.dataset.target) || $(`[data-id="${row.dataset.target}"]`);
  if (el) {
    selectElement(el);
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
});

/* ---------- canvas selection ---------- */
artboard.addEventListener('click', e => {
  const placed = e.target.closest('.placed');
  if (placed) { selectElement(placed); return; }

  const check = e.target.closest('.check');
  if (check) {
    check.querySelector('.cbox')?.classList.toggle('is-done');
    pushHistory();
  }
  const note = e.target.closest('.note-item');
  if (note) {
    $$('.note-item').forEach(n => n.classList.remove('is-on'));
    note.classList.add('is-on');
  }
  const nav = e.target.closest('.nav-item');
  if (nav) {
    $$('.nav-item', artboard).forEach(n => n.classList.remove('is-on'));
    nav.classList.add('is-on');
  }
  const sel = e.target.closest('[data-sel]') || (e.target === artboard ? artboard : null);
  if (sel) selectElement(sel);
});

/* ---------- undo / redo ---------- */
$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);
document.addEventListener('keydown', e => {
  const t = e.target;
  const editing = t.isContentEditable || /INPUT|SELECT|TEXTAREA/.test(t.tagName);
  if ((e.key === 'Backspace' || e.key === 'Delete') && !editing) {
    e.preventDefault();
    $('#delBtn').click();
  }
  if (e.key === 'Escape') selectElement(artboard);
});

/* ---------- zoom & fit ---------- */
function applyScale() {
  wrap.style.width = 1180 * scale + 'px';
  wrap.style.height = 760 * scale + 'px';
  artboard.style.transform = `scale(${scale})`;
  $('#zoomVal').textContent = Math.round(scale * 100) + '%';
}
function fit() {
  const pad = window.innerWidth > 760 ? 100 : 40;
  const s = Math.min((stage.clientWidth - pad) / 1180, (stage.clientHeight - pad) / 760, 1);
  scale = Math.max(0.25, s);
  applyScale();
}
$('#zoomIn').addEventListener('click', () => { scale = Math.min(1.5, Math.round((scale + 0.1) * 10) / 10); applyScale(); });
$('#zoomOut').addEventListener('click', () => { scale = Math.max(0.3, Math.round((scale - 0.1) * 10) / 10); applyScale(); });
window.addEventListener('resize', fit);

/* ---------- preview ---------- */
$('#previewBtn').addEventListener('click', () => {
  const on = document.body.classList.toggle('preview');
  $('#previewBtn').querySelector('span').textContent = on ? '退出' : '预览';
  $('#previewBtn').querySelector('use').setAttribute('href', on ? '#i-x' : '#i-eye');
  $$('.is-sel', artboard).forEach(n => n.classList.remove('is-sel'));
  setTimeout(fit, 30);
});

/* ---------- tabs ---------- */
function setTab(name) {
  $$('.seg-btn').forEach(b => b.classList.toggle('is-on', b.dataset.tab === name));
  $$('.tab-body').forEach(p => p.classList.toggle('hide', p.dataset.panel !== name));
}
$$('.seg-btn').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

$('#iconSearch').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  let n = 0;
  $$('.icon-cell', grid).forEach(cell => {
    const hit = cell.dataset.icon.includes(q);
    cell.classList.toggle('hide', !hit);
    if (hit) n++;
  });
  $('#iconEmpty').classList.toggle('hide', n > 0);
});

/* ---------- icons: click & drag ---------- */
grid.addEventListener('click', e => {
  const cell = e.target.closest('.icon-cell'); if (!cell) return;
  pushHistory();
  docBody.insertAdjacentHTML('beforeend',
    `<div class="add-icon-row" data-removable="1"><svg><use href="#i-${cell.dataset.icon}"/></svg></div>`);
  docBody.lastElementChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  toast('已添加图标');
});
grid.addEventListener('dragstart', e => {
  const cell = e.target.closest('.icon-cell'); if (!cell) return;
  e.dataTransfer.setData('text/plain', cell.dataset.icon);
  e.dataTransfer.effectAllowed = 'copy';
});
artboard.addEventListener('dragover', e => {
  if (e.dataTransfer.types.includes('text/plain')) e.preventDefault();
});
artboard.addEventListener('drop', e => {
  const name = e.dataTransfer.getData('text/plain');
  if (!name || !ICONS[name]) return;
  e.preventDefault();
  const r = artboard.getBoundingClientRect();
  const x = Math.max(6, Math.min(1150, (e.clientX - r.left) / scale - 11));
  const y = Math.max(6, Math.min(730, (e.clientY - r.top) / scale - 11));
  pushHistory();
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('class', 'placed');
  el.setAttribute('viewBox', '0 0 24 24');
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.innerHTML = `<use href="#i-${name}"/>`;
  artboard.appendChild(el);
  selectElement(el);
  toast('已添加图标');
});

/* ---------- component blocks ---------- */
const BLOCKS = [
  { name: '按钮', preview: '<span class="bp-btn">按钮</span>', html: '<button class="add-btn" data-removable="1"><svg><use href="#i-plus"/></svg>新建笔记</button>' },
  { name: '输入框', preview: '<span class="bp-input"></span>', html: '<div class="add-input" data-removable="1">输入标题…</div>' },
  { name: '标签', preview: '<span class="bp-tag">标签</span>', html: '<div class="add-icon-row" data-removable="1"><span class="tag"><i class="dot blue"></i>设计系统</span><span class="tag"><i class="dot green"></i>组件</span><span class="tag"><i class="dot amber"></i>规范</span></div>' },
  { name: '待办', preview: '<span class="bp-check"><svg><use href="#i-check"/></svg></span><span class="bp-line short"></span>', html: '<div class="checks" data-removable="1"><label class="check"><span class="cbox"><svg><use href="#i-check"/></svg></span>新的待办事项</label></div>' },
  { name: '引用', preview: '<span class="bp-quote"></span><span class="bp-line short"></span>', html: '<div class="quote" data-removable="1"><p>把判断写下来，规范才有温度。</p><span>— 备注</span></div>' },
  { name: '分割线', preview: '<span class="bp-rule"></span>', html: '<hr class="add-rule" data-removable="1">' },
  { name: '提示块', preview: '<span class="bp-check"><svg><use href="#i-zap"/></svg></span><span class="bp-line"></span>', html: '<div class="callout" data-removable="1"><span class="callout-ico"><svg><use href="#i-zap"/></svg></span><div><strong>默认克制</strong><p>同一屏内只保留一个主按钮。</p></div></div>' },
  { name: '封面图', preview: '<span class="bp-img"></span>', html: '<div class="imgph" data-removable="1"><svg><use href="#i-image"/></svg><span>封面图</span></div>' }
];

$('#blockGrid').innerHTML = BLOCKS.map((b, i) =>
  `<button class="block-card" data-block="${i}"><span class="bp">${b.preview}</span><span class="bn">${b.name}</span></button>`).join('');

$('#blockGrid').addEventListener('click', e => {
  const card = e.target.closest('.block-card'); if (!card) return;
  pushHistory();
  docBody.insertAdjacentHTML('beforeend', BLOCKS[card.dataset.block].html);
  docBody.lastElementChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  toast('已插入组件');
});

/* ---------- toolbar tools ---------- */
$$('.tool[data-tool]').forEach(btn => {
  btn.addEventListener('click', () => {
    $$('.tool[data-tool]').forEach(b => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    const t = btn.dataset.tool;
    if (t === 'select' || t === 'frame') selectElement(artboard);
    if (t === 'text') { selectElement($('#docTitle')); $('#docTitle').focus(); }
    if (t === 'icon') setTab('icons');
    if (t === 'image') {
      pushHistory();
      docBody.insertAdjacentHTML('beforeend', BLOCKS[7].html);
      docBody.lastElementChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    if (t === 'shape') {
      pushHistory();
      docBody.insertAdjacentHTML('beforeend', BLOCKS[5].html);
      docBody.lastElementChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });
});

/* ---------- export ---------- */
$('#exportBtn').addEventListener('click', async () => {
  try {
    const css = await fetch('styles.css').then(r => r.text());
    const clone = artboard.cloneNode(true);
    clone.style.transform = 'none';
    clone.querySelectorAll('.is-sel').forEach(n => n.classList.remove('is-sel'));
    const doc = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><title>笔记界面</title>
<style>${css}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f2f2ef;overflow:auto;padding:40px}
.artboard{flex:none;box-shadow:0 0 0 1px rgba(23,23,26,.06),0 18px 50px -18px rgba(23,23,26,.18)}
</style></head><body>${sprite.outerHTML}${clone.outerHTML}</body></html>`;
    const blob = new Blob([doc], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '笔记界面.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('已导出 HTML');
  } catch (err) {
    toast('导出失败');
  }
});

/* ---------- init ---------- */
fit();
selected = artboard;
updateInspector();
pushHistory();
window.addEventListener('load', fit);

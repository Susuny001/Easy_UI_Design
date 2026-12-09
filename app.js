const ICON_SET = window.ICONS;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const sprite = $('#sprite');
sprite.innerHTML = Object.entries(ICON_SET).map(([name, body]) =>
  `<symbol id="i-${name}" viewBox="0 0 24 24">${body}</symbol>`).join('');

const grid = $('#iconGrid');
grid.innerHTML = Object.keys(ICON_SET).map(name =>
  `<button class="icon-cell" draggable="true" data-icon="${name}" title="${name}"><svg><use href="#i-${name}"/></svg></button>`
).join('');

const framesEl = $('#frames');
const scene = $('#scene');
const sceneWrap = $('#sceneWrap');
const canvasView = $('#canvasView');
const layerList = $('#layerList');
const overlay = $('#selOverlay');
const sizeTag = $('#sizeTag');
const toastEl = $('#toast');
const ctxMenu = $('#ctxMenu');
const devicePop = $('#devicePop');
const docRoot = document.body;

let scale = 1;
let selected = null;
let history = [];
let hIndex = -1;
let frameSeq = 1;
let elSeq = 0;
let nodeSeq = 0;
let drag = null;
let resizing = null;
const collapsed = new Set();

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => toastEl.classList.remove('on'), 1500);
}
const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const frameOf = el => el && (el.classList.contains('frame') ? el : el.closest('.frame'));

/* ---------- history ---------- */
function pushHistory() {
  const s = framesEl.innerHTML;
  if (history[hIndex] === s) return;
  history = history.slice(0, hIndex + 1);
  history.push(s);
  if (history.length > 40) history.shift();
  hIndex = history.length - 1;
}
function syncSeq() {
  frameSeq = Math.max(1, ...$$('.frame').map(f => parseInt(f.id.replace('f', ''), 10) || 0));
  elSeq = Math.max(0, ...$$('[id^="el-"]').map(e => parseInt(e.id.replace('el-', ''), 10) || 0));
  nodeSeq = Math.max(0, ...$$('[id^="nd-"]').map(e => parseInt(e.id.replace('nd-', ''), 10) || 0));
}
function restore() {
  framesEl.innerHTML = history[hIndex];
  syncSeq();
  renderLayers();
  updateFrameLabels();
  selected = null;
  updateSceneSize();
  fit();
  select($$('.frame')[0]);
}
function undo() { if (hIndex > 0) { hIndex--; restore(); toast('已撤销'); } }
function redo() { if (hIndex < history.length - 1) { hIndex++; restore(); toast('已重做'); } }

/* ---------- layers ---------- */
const NAME_MAP = {
  'kit-head': '标题区', 'kit-card': '卡片', 'kc-head': '卡片标题', 'kh-right': '操作区',
  'kh-left': '标题信息', 'kh-meta': '说明', 'type-list': '文本列表', 'type-row': '文本行',
  'color-grid': '色板', 'swatch': '色块', 'sw-fill': '填充', 'btn-row': '按钮组',
  'ui-field': '输入框', 'ui-switch': '开关', 'ui-check': '复选框', 'control-row': '控件行',
  'avatar-stack': '头像组', 'ui-avatars': '头像组', 'progress': '进度条',
  'icon-kit': '图标网格', 'ic': '图标', 'ui-card': '卡片', 'uc-head': '卡片头部',
  'uc-foot': '卡片底部', 'ui-nav': '导航栏', 'ui-search': '搜索框', 'ui-modal': '弹窗',
  'um-foot': '操作区', 'chart': '图表', 'ui-img': '图片', 'ui-center': '居中容器'
};
const SKIP_TAGS = new Set(['svg', 'use', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'i', 'kbd', 's', 'br']);

const isLayerNode = el => !SKIP_TAGS.has(el.tagName.toLowerCase()) && !el.classList.contains('dot');
const layerChildren = el => [...el.children].filter(isLayerNode);

function inferName(el) {
  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (el.children.length === 0 && text) return text.length > 16 ? text.slice(0, 16) + '…' : text;
  for (const cls in NAME_MAP) if (el.classList.contains(cls)) return NAME_MAP[cls];
  if (text && text.length <= 12) return text;
  return '容器';
}

function prepareTree() {
  $$('.frame', framesEl).forEach(frame => {
    const walk = el => {
      [...el.children].forEach(c => {
        if (!isLayerNode(c)) return;
        if (!c.id) c.id = 'nd-' + (++nodeSeq);
        if (!c.dataset.name) c.dataset.name = inferName(c);
        if (!c.hasAttribute('data-sel')) c.setAttribute('data-sel', '');
        walk(c);
      });
    };
    walk(frame);
  });
}

const iconFor = el => {
  if (el.classList.contains('frame')) return 'frame';
  if (el.classList.contains('kit-head')) return 'type';
  if (el.classList.contains('kit-card')) return 'layers';
  if (el.matches('.kh-right,.btn-row,.control-row')) return 'layers';
  if (el.matches('.kc-head,.kh-left,.kh-meta,.type-list,.type-row,.el-text')) return 'type';
  if (el.classList.contains('ui-btn') || el.classList.contains('el-rect')) return 'square';
  if (el.classList.contains('ui-field')) return 'edit';
  if (el.classList.contains('ui-switch') || el.classList.contains('progress')) return 'sliders';
  if (el.classList.contains('swatch') || el.classList.contains('sw-fill') || el.classList.contains('color-grid')) return 'circle';
  if (el.classList.contains('avatar-stack') || el.classList.contains('ui-avatars')) return 'user';
  if (el.classList.contains('ic') || el.classList.contains('icon-kit') || el.classList.contains('el-icon')) return 'star';
  if (el.classList.contains('el-img') || el.classList.contains('ui-img')) return 'image';
  if (el.classList.contains('ui-tag')) return 'tag';
  if (el.matches('h1,h2,h3,p,span,strong,em,button')) return 'type';
  return 'square';
};

function renderNode(el, depth) {
  const kids = layerChildren(el);
  const hasKids = kids.length > 0;
  const closed = collapsed.has(el.id);
  const hidden = el.style.visibility === 'hidden';
  let out = `<div class="layer-row ${el === selected ? 'is-on' : ''} ${el.classList.contains('frame') ? 'is-frame' : ''}"
    data-target="${el.id}" style="--d:${depth}">
    <button class="lr-chev ${hasKids ? '' : 'empty'}" data-toggle="${el.id}" title="展开 / 折叠">
      <svg class="${closed ? 'closed' : ''}"><use href="#i-chevron-down"/></svg>
    </button>
    <svg class="lr-icon"><use href="#i-${iconFor(el)}"/></svg>
    <span class="lr-name">${escapeHtml(el.dataset.name || '图层')}</span>
    <button class="lr-eye ${hidden ? 'off' : ''}" data-eye="${el.id}" title="显示 / 隐藏"><svg><use href="#i-eye"/></svg></button>
  </div>`;
  if (hasKids && !closed) out += kids.map(k => renderNode(k, depth + 1)).join('');
  return out;
}

function renderLayers() {
  prepareTree();
  layerList.innerHTML = $$('.frame', framesEl).map(frame => renderNode(frame, 0)).join('');
}

function updateLayerHighlight() {
  $$('.layer-row', layerList).forEach(row => {
    row.classList.toggle('is-on', selected && row.dataset.target === selected.id);
  });
  const fr = frameOf(selected);
  $$('.frame-wrap').forEach(w => w.classList.toggle('is-active', w.querySelector('.frame') === fr));
}

/* ---------- selection ---------- */
function select(el) {
  if (!el) return;
  selected = el;
  updateInspector();
  updateLayerHighlight();
  updateOverlay();
}

function updateOverlay() {
  if (!selected || docRoot.classList.contains('preview')) {
    overlay.classList.add('hide');
    return;
  }
  const sr = selected.getBoundingClientRect();
  const cr = scene.getBoundingClientRect();
  overlay.classList.remove('hide');
  overlay.style.left = (sr.left - cr.left) / scale + 'px';
  overlay.style.top = (sr.top - cr.top) / scale + 'px';
  overlay.style.width = sr.width / scale + 'px';
  overlay.style.height = sr.height / scale + 'px';
  const w = Math.round(sr.width / scale);
  const h = Math.round(sr.height / scale);
  sizeTag.textContent = `${w} × ${h}`;
  sizeTag.classList.toggle('hide', selected.classList.contains('frame'));
}

/* ---------- drag ---------- */
framesEl.addEventListener('pointerdown', e => {
  if (e.button !== 0 || docRoot.classList.contains('preview')) return;
  const el = e.target.closest('[data-sel]');
  if (!el) return;
  select(el);
  if (el.classList.contains('frame')) return;
  if (e.target.closest('[contenteditable="true"]')) return;
  const cs = getComputedStyle(el);
  if (cs.position === 'static') return;
  drag = {
    el, startX: e.clientX, startY: e.clientY,
    left: parseFloat(cs.left) || el.offsetLeft,
    top: parseFloat(cs.top) || el.offsetTop,
    moved: false
  };
  el.setPointerCapture?.(e.pointerId);
});

window.addEventListener('pointermove', e => {
  if (resizing) {
    const dx = (e.clientX - resizing.startX) / scale;
    const dy = (e.clientY - resizing.startY) / scale;
    const h = resizing.handle;
    let L = resizing.left, T = resizing.top, W = resizing.w, H = resizing.h;
    if (h.includes('e')) W = resizing.w + dx;
    if (h.includes('s')) H = resizing.h + dy;
    if (h.includes('w')) { W = resizing.w - dx; L = resizing.left + dx; }
    if (h.includes('n')) { H = resizing.h - dy; T = resizing.top + dy; }
    W = Math.max(24, Math.round(W));
    H = Math.max(24, Math.round(H));
    if (resizing.isFrame) {
      resizing.el.style.width = W + 'px';
      resizing.el.style.height = H + 'px';
    } else {
      resizing.el.style.left = L + 'px';
      resizing.el.style.top = T + 'px';
      resizing.el.style.width = W + 'px';
      resizing.el.style.height = H + 'px';
    }
    resizing.moved = Math.abs(dx) > 1 || Math.abs(dy) > 1;
    updateOverlay();
    return;
  }
  if (!drag) return;
  const dx = (e.clientX - drag.startX) / scale;
  const dy = (e.clientY - drag.startY) / scale;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) drag.moved = true;
  drag.el.style.left = drag.left + dx + 'px';
  drag.el.style.top = drag.top + dy + 'px';
  updateOverlay();
});

window.addEventListener('pointerup', () => {
  if (resizing) {
    if (resizing.moved) {
      updateFrameLabels();
      pushHistory();
      if (resizing.isFrame) { updateSceneSize(); fit(); }
      updateInspector();
    }
    resizing = null;
  }
  if (drag) {
    if (drag.moved) { pushHistory(); updateInspector(); }
    drag = null;
  }
});

/* ---------- resize handles ---------- */
overlay.addEventListener('pointerdown', e => {
  const h = e.target.closest('.handle');
  if (!h || !selected) return;
  e.preventDefault();
  e.stopPropagation();
  const isFrame = selected.classList.contains('frame');
  if (isFrame && h.dataset.h !== 'se') return;
  resizing = {
    el: selected, handle: h.dataset.h, isFrame,
    startX: e.clientX, startY: e.clientY,
    left: selected.offsetLeft, top: selected.offsetTop,
    w: selected.offsetWidth, h: selected.offsetHeight, moved: false
  };
});

/* ---------- layer clicks ---------- */
layerList.addEventListener('click', e => {
  const chev = e.target.closest('.lr-chev');
  if (chev && !chev.classList.contains('empty')) {
    e.stopPropagation();
    const id = chev.dataset.toggle;
    if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
    const top = layerList.scrollTop;
    renderLayers();
    updateLayerHighlight();
    layerList.scrollTop = top;
    return;
  }
  const eye = e.target.closest('.lr-eye');
  if (eye) {
    e.stopPropagation();
    const el = document.getElementById(eye.dataset.eye);
    if (!el) return;
    const hide = el.style.visibility !== 'hidden';
    el.style.visibility = hide ? 'hidden' : '';
    eye.classList.toggle('off', hide);
    pushHistory();
    return;
  }
  const row = e.target.closest('.layer-row');
  if (!row) return;
  const el = document.getElementById(row.dataset.target);
  if (el) select(el);
});

document.addEventListener('dblclick', e => {
  const t = e.target.closest('.el-text');
  if (!t) return;
  t.contentEditable = 'true';
  t.focus();
  const range = document.createRange();
  range.selectNodeContents(t);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(range);
});
document.addEventListener('focusout', e => {
  if (e.target.classList && e.target.classList.contains('el-text')) {
    e.target.contentEditable = 'false';
    pushHistory();
  }
});
document.addEventListener('keydown', e => {
  const t = e.target;
  if (t.isContentEditable || /INPUT|SELECT|TEXTAREA/.test(t.tagName)) return;
  const k = e.key.toLowerCase();
  const mod = e.metaKey || e.ctrlKey;
  if ((e.key === 'Backspace' || e.key === 'Delete')) { e.preventDefault(); $('#delBtn').click(); }
  if (e.key === 'Escape') { hideCtx(); hideDevicePop(); select($$('.frame')[0]); }
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'c') { e.preventDefault(); copySelected(); return; }
  if (mod && k === 'v') { e.preventDefault(); pasteClipboard(); return; }
  if (mod && k === 'd') { e.preventDefault(); duplicateSelected(); return; }
  if (!mod) {
    const map = { v: 'select', f: 'frame', r: 'shape', t: 'text', i: 'icon' };
    const tool = map[k];
    if (tool) $(`.tool[data-tool="${tool}"]`)?.click();
  }
});

/* ---------- inspector ---------- */
const selName = $('#selName');
const selPath = $('#selPath');
const radiusRange = $('#radiusRange');
const fillHex = $('#fillHex');
const fillChip = $('#fillChip');
const fFont = $('#fFont');
const fWeight = $('#fWeight');
const FILLS = ['#FFFFFF', '#F7F7F4', '#1B1B1E', '#1F6FEB', '#3AA274', '#D29A3A', '#D2697A'];
const TEXTS = ['#17171A', '#3D3D39', '#8A8A83', '#1F6FEB', '#3AA274', '#D29A3A', '#D2697A'];
const BG_COLORS = ['#FFFFFF', '#F7F7F4', '#F2F2EF', '#1B1B1E', '#EEF3FD', '#E8F3EE', '#FBF0E4', '#F7E9EC'];
const DEVICES = {
  phone: { name: '手机', w: 390, h: 844 },
  tablet: { name: '平板', w: 768, h: 1024 },
  desktop: { name: '电脑', w: 1440, h: 900 }
};
let lastDevice = 'phone';

const bgHex = $('#bgHex');
const bgChip = $('#bgChip');
const bgSwatches = $('#bgSwatches');

$('#bgSwatches').innerHTML = BG_COLORS.map(c =>
  `<button class="sw" data-color="${c}" style="background:${c}" title="${c}"></button>`).join('');

function artboardOf(el) {
  if (!el) return $$('.frame')[0] || null;
  return el.classList.contains('frame') ? el : frameOf(el);
}

function syncArtboard() {
  const fr = artboardOf(selected);
  if (!fr) return;
  const bg = toHex(getComputedStyle(fr).backgroundColor) || '#FFFFFF';
  bgHex.value = bg;
  bgChip.style.background = bg === '—' ? 'transparent' : bg;
  $$('.sw', bgSwatches).forEach(b => b.classList.toggle('is-on', b.dataset.color.toUpperCase() === bg.toUpperCase()));
  const w = fr.offsetWidth;
  const h = fr.offsetHeight;
  $$('.device-btn').forEach(b => {
    const d = DEVICES[b.dataset.device];
    b.classList.toggle('is-on', d.w === w && d.h === h);
  });
}

function applyDevice(key) {
  const d = DEVICES[key];
  const fr = artboardOf(selected);
  if (!d || !fr) return;
  lastDevice = key;
  fr.style.width = d.w + 'px';
  fr.style.height = d.h + 'px';
  updateFrameLabels();
  pushHistory();
  fit();
  select(fr);
  syncArtboard();
  toast('已切换为' + d.name + '画板');
}

$$('.device-btn').forEach(b => b.addEventListener('click', () => applyDevice(b.dataset.device)));

bgSwatches.addEventListener('click', e => {
  const b = e.target.closest('.sw');
  const fr = artboardOf(selected);
  if (!b || !fr) return;
  fr.style.backgroundColor = b.dataset.color;
  pushHistory();
  syncArtboard();
});
bgHex.addEventListener('change', e => {
  const fr = artboardOf(selected);
  if (!fr) return;
  let v = e.target.value.trim();
  if (!v.startsWith('#')) v = '#' + v;
  if (!/^#[0-9a-fA-F]{6}$/.test(v)) { toast('颜色格式无效'); return; }
  fr.style.backgroundColor = v;
  pushHistory();
  syncArtboard();
});

$('#fillSwatches').innerHTML = FILLS.map(c =>
  `<button class="sw" data-color="${c}" style="background:${c}" title="${c}"></button>`).join('');
$('#textSwatches').innerHTML = TEXTS.map(c =>
  `<button class="sw" data-color="${c}" style="background:${c}" title="${c}"></button>`).join('');

function toHex(rgb) {
  const m = rgb.match(/[\d.]+/g);
  if (!m) return null;
  if (m.length > 3 && parseFloat(m[3]) === 0) return null;
  return '#' + m.slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function updateInspector() {
  if (!selected) return;
  const el = selected;
  const cs = getComputedStyle(el);
  const isFrame = el.classList.contains('frame');
  const name = el.dataset.name || '图层';
  selName.textContent = name;
  $('#fillSection').classList.toggle('hide', isFrame);
  const fr = frameOf(el);
  selPath.textContent = isFrame ? `页面 1 / ${name}` : `页面 1 / ${fr.dataset.name} / ${name}`;

  $('#fWidth').value = Math.round(el.offsetWidth);
  $('#fHeight').value = Math.round(el.offsetHeight);
  $('#fX').value = Math.round(el.offsetLeft);
  $('#fY').value = Math.round(el.offsetTop);
  $('#fX').disabled = $('#fY').disabled = isFrame;

  const r = Math.round(parseFloat(cs.borderTopLeftRadius) || 0);
  radiusRange.value = Math.min(32, r);
  $('#radiusVal').textContent = r;

  const bg = toHex(cs.backgroundColor);
  fillHex.value = bg || '—';
  fillChip.style.background = bg || 'transparent';
  $$('.sw', $('#fillSwatches')).forEach(b => b.classList.toggle('is-on', b.dataset.color === bg));

  const fs = Math.round(parseFloat(cs.fontSize) || 12);
  fFont.value = fs;
  fWeight.value = String(Math.round(parseFloat(cs.fontWeight) / 100) * 100);
  const fg = toHex(cs.color);
  $$('.sw', $('#textSwatches')).forEach(b => b.classList.toggle('is-on', b.dataset.color === fg));

  const op = Math.round((parseFloat(cs.opacity) || 1) * 100);
  $('#opacityRange').value = op;
  $('#opacityVal').textContent = op + '%';

  const align = cs.textAlign === 'center' ? 'center' : cs.textAlign === 'right' ? 'right' : 'left';
  $$('.align-row button').forEach(b => b.classList.toggle('is-on', b.dataset.align === align));
  syncArtboard();
}

$('#fWidth').addEventListener('change', e => {
  if (!selected) return;
  selected.style.width = Math.max(8, +e.target.value) + 'px';
  if (selected.classList.contains('frame')) { updateFrameLabels(); updateSceneSize(); }
  updateOverlay();
  syncArtboard();
  pushHistory();
});
$('#fHeight').addEventListener('change', e => {
  if (!selected) return;
  selected.style.height = Math.max(8, +e.target.value) + 'px';
  if (selected.classList.contains('frame')) { updateFrameLabels(); updateSceneSize(); }
  updateOverlay();
  syncArtboard();
  pushHistory();
});
$('#fX').addEventListener('change', e => {
  if (!selected || selected.classList.contains('frame')) return;
  selected.style.left = e.target.value + 'px';
  updateOverlay();
  pushHistory();
});
$('#fY').addEventListener('change', e => {
  if (!selected || selected.classList.contains('frame')) return;
  selected.style.top = e.target.value + 'px';
  updateOverlay();
  pushHistory();
});
radiusRange.addEventListener('input', e => {
  if (!selected) return;
  selected.style.borderRadius = e.target.value + 'px';
  $('#radiusVal').textContent = e.target.value;
});
radiusRange.addEventListener('change', () => pushHistory());
$('#opacityRange').addEventListener('input', e => {
  if (!selected) return;
  selected.style.opacity = e.target.value / 100;
  $('#opacityVal').textContent = e.target.value + '%';
});
$('#opacityRange').addEventListener('change', () => pushHistory());
fillHex.addEventListener('change', e => {
  if (!selected) return;
  let v = e.target.value.trim();
  if (!v.startsWith('#')) v = '#' + v;
  if (!/^#[0-9a-fA-F]{6}$/.test(v)) { toast('颜色格式无效'); return; }
  selected.style.backgroundColor = v;
  fillChip.style.background = v;
  $$('.sw', $('#fillSwatches')).forEach(b => b.classList.toggle('is-on', b.dataset.color.toUpperCase() === v.toUpperCase()));
  pushHistory();
  syncArtboard();
});
$('#fillSwatches').addEventListener('click', e => {
  const b = e.target.closest('.sw');
  if (!b || !selected) return;
  selected.style.backgroundColor = b.dataset.color;
  fillHex.value = b.dataset.color;
  fillChip.style.background = b.dataset.color;
  $$('.sw', $('#fillSwatches')).forEach(n => n.classList.remove('is-on'));
  b.classList.add('is-on');
  pushHistory();
  syncArtboard();
});
$('#textSwatches').addEventListener('click', e => {
  const b = e.target.closest('.sw');
  if (!b || !selected) return;
  selected.style.color = b.dataset.color;
  $$('.sw', $('#textSwatches')).forEach(n => n.classList.remove('is-on'));
  b.classList.add('is-on');
  pushHistory();
});
fFont.addEventListener('change', e => {
  if (!selected) return;
  selected.style.fontSize = e.target.value + 'px';
  pushHistory();
});
fWeight.addEventListener('change', e => {
  if (!selected) return;
  selected.style.fontWeight = e.target.value;
  pushHistory();
});
$$('.align-row button').forEach(b => {
  b.addEventListener('click', () => {
    if (!selected) return;
    selected.style.textAlign = b.dataset.align;
    $$('.align-row button').forEach(n => n.classList.toggle('is-on', n === b));
    pushHistory();
  });
});
$('#delBtn').addEventListener('click', () => {
  if (!selected) return;
  if (selected.classList.contains('frame')) { toast('画板不可删除'); return; }
  const fr = frameOf(selected);
  selected.remove();
  pushHistory();
  renderLayers();
  select(fr);
  toast('已删除图层');
});
$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);

/* ---------- scene / zoom ---------- */
function updateFrameLabels() {
  $$('.frame-wrap').forEach(w => {
    const f = w.querySelector('.frame');
    const em = w.querySelector('.frame-label em');
    if (f && em) em.textContent = `${f.offsetWidth} × ${f.offsetHeight}`;
  });
}
function updateSceneSize() {
  const w = scene.scrollWidth;
  const h = scene.scrollHeight;
  sceneWrap.style.width = w * scale + 'px';
  sceneWrap.style.height = h * scale + 'px';
}
function applyScale() {
  scene.style.transform = `scale(${scale})`;
  updateSceneSize();
  $('#zoomVal').textContent = Math.round(scale * 100) + '%';
  updateOverlay();
}
function fit() {
  const w = scene.scrollWidth;
  const h = scene.scrollHeight;
  if (!w || !h) return;
  const s = Math.min((canvasView.clientWidth - 32) / w, (canvasView.clientHeight - 32) / h, 1.15);
  scale = Math.max(0.2, Math.round(s * 100) / 100);
  applyScale();
}
$('#zoomIn').addEventListener('click', () => { scale = Math.min(1.6, Math.round((scale + 0.1) * 10) / 10); applyScale(); });
$('#zoomOut').addEventListener('click', () => { scale = Math.max(0.2, Math.round((scale - 0.1) * 10) / 10); applyScale(); });
$('#fitBtn').addEventListener('click', fit);
window.addEventListener('resize', fit);

canvasView.addEventListener('click', e => {
  if (e.target === canvasView || e.target === sceneWrap || e.target === scene) {
    const f = $$('.frame')[0];
    if (f) select(f);
  }
});
scene.addEventListener('click', e => {
  const lab = e.target.closest('.frame-label');
  if (lab) select(lab.parentElement.querySelector('.frame'));
});

/* ---------- add frame ---------- */
function addFrame(key) {
  const k = DEVICES[key] ? key : 'phone';
  const d = DEVICES[k];
  lastDevice = k;
  frameSeq++;
  const n = $$('.frame').length + 1;
  const name = d.name + '画板' + (n > 1 ? ' ' + n : '');
  const wrap = document.createElement('div');
  wrap.className = 'frame-wrap';
  wrap.innerHTML = `<div class="frame-label"><span>${name}</span><em>${d.w} × ${d.h}</em></div>
    <div class="frame" id="f${frameSeq}" data-sel data-id="f${frameSeq}" data-name="${name}" style="width:${d.w}px;height:${d.h}px"></div>`;
  framesEl.appendChild(wrap);
  updateFrameLabels();
  pushHistory();
  renderLayers();
  fit();
  select(wrap.querySelector('.frame'));
  syncArtboard();
  toast('已新建' + d.name + '画板');
}

function openDevicePop() {
  const r = $('#addFrameBtn').getBoundingClientRect();
  devicePop.classList.remove('hide');
  const pr = devicePop.getBoundingClientRect();
  devicePop.style.left = Math.min(r.left - 8, window.innerWidth - pr.width - 8) + 'px';
  devicePop.style.top = Math.min(r.bottom + 6, window.innerHeight - pr.height - 8) + 'px';
}

$('#addFrameBtn').addEventListener('click', e => {
  e.stopPropagation();
  if (devicePop.classList.contains('hide')) openDevicePop(); else hideDevicePop();
});
devicePop.addEventListener('click', e => {
  const item = e.target.closest('[data-device]');
  if (!item) return;
  hideDevicePop();
  addFrame(item.dataset.device);
});

/* ---------- insert ---------- */
function insertEl({ w, h, name, cls = '', html, x, y }) {
  const fr = frameOf(selected) || $$('.frame')[0];
  if (!fr) return null;
  const id = 'el-' + (++elSeq);
  const left = x != null ? Math.round(x) : Math.round((fr.offsetWidth - w) / 2);
  const top = y != null ? Math.round(y) : Math.round(100 + (elSeq % 6) * 22);
  const el = document.createElement('div');
  el.className = 'el ' + cls;
  el.id = id;
  el.setAttribute('data-sel', '');
  el.dataset.id = id;
  el.dataset.name = name;
  el.dataset.removable = '1';
  el.style.cssText = `left:${left}px;top:${top}px;width:${w}px;height:${h}px`;
  el.innerHTML = html;
  fr.appendChild(el);
  prepareTree();
  pushHistory();
  renderLayers();
  select(el);
  toast('已添加「' + name + '」');
  return el;
}

/* ---------- components ---------- */
const COMPONENTS = [
  { name: '按钮', w: 140, h: 38, preview: '<span class="cp-btn">按钮</span>', html: '<button class="ui-btn primary" style="width:100%;height:100%">主要按钮</button>' },
  { name: '输入框', w: 240, h: 38, preview: '<span class="cp-input"></span>', html: '<div class="ui-field" style="height:100%;margin:0"><span>输入内容</span></div>' },
  { name: '标签', w: 96, h: 28, preview: '<span class="cp-tag">标签</span>', html: '<span class="ui-tag" style="width:100%;height:100%;justify-content:center">标签</span>' },
  { name: '卡片', w: 260, h: 120, preview: '<span class="cp-card"><i class="cp-line"></i><i class="cp-line short"></i></span>', html: '<div class="ui-card"><div class="uc-head"><span>卡片标题</span><svg><use href="#i-more-h"/></svg></div><p>支撑说明文字，保持一到两行。</p><div class="uc-foot"><span class="ui-tag sm">标签</span><span>12:24</span></div></div>' },
  { name: '导航栏', w: 320, h: 50, preview: '<span class="cp-nav"><i></i><i></i></span>', html: '<div class="ui-nav"><svg><use href="#i-arrow-left"/></svg><strong>页面标题</strong><svg><use href="#i-more-h"/></svg></div>' },
  { name: '搜索', w: 240, h: 36, preview: '<span class="cp-search"></span>', html: '<div class="ui-search"><svg><use href="#i-search"/></svg><span>搜索</span></div>' },
  { name: '头像组', w: 120, h: 36, preview: '<span class="cp-avatars"><i></i><i></i><i></i></span>', html: '<div class="ui-avatars"><span>安</span><span>林</span><span>M</span></div>' },
  { name: '开关', w: 56, h: 30, preview: '<span class="cp-switch"></span>', html: '<div class="ui-center" style="height:100%;display:flex;align-items:center;justify-content:center"><span class="ui-switch on"><i></i></span></div>' },
  { name: '进度', w: 220, h: 24, preview: '<span class="cp-progress"></span>', html: '<div class="ui-center" style="height:100%;display:flex;align-items:center"><div class="progress" style="margin:0"><i style="width:62%"></i></div></div>' },
  { name: '图表', w: 260, h: 140, preview: '<span class="cp-chart"><i style="height:12px"></i><i style="height:22px"></i><i style="height:16px"></i><i style="height:28px"></i><i style="height:20px"></i></span>', html: '<div class="ui-card"><div class="uc-head"><span>数据概览</span><svg><use href="#i-more-h"/></svg></div><div class="chart" style="margin-top:8px"><i style="height:34%"></i><i class="on" style="height:58%"></i><i style="height:44%"></i><i class="on" style="height:76%"></i><i style="height:52%"></i><i style="height:64%"></i><i class="on" style="height:88%"></i></div></div>' },
  { name: '弹窗', w: 300, h: 172, preview: '<span class="cp-modal"></span>', html: '<div class="ui-modal"><strong>对话框标题</strong><p>用于确认关键操作，说明文字保持简短。</p><div class="um-foot"><button class="ui-btn">取消</button><button class="ui-btn primary">确认</button></div></div>' },
  { name: '图片', w: 220, h: 140, preview: '<span class="cp-img"></span>', html: '<div class="el-img" style="width:100%;height:100%"><svg><use href="#i-image"/></svg></div>' }
];

$('#compGrid').innerHTML = COMPONENTS.map((c, i) =>
  `<button class="comp-card" data-comp="${i}"><span class="comp-prev">${c.preview}</span><span class="comp-name">${c.name}</span></button>`).join('');

$('#compGrid').addEventListener('click', e => {
  const card = e.target.closest('.comp-card');
  if (!card) return;
  const c = COMPONENTS[card.dataset.comp];
  insertEl({ w: c.w, h: c.h, name: c.name, html: c.html });
});

/* ---------- icons ---------- */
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

grid.addEventListener('click', e => {
  const cell = e.target.closest('.icon-cell');
  if (!cell) return;
  insertEl({ w: 28, h: 28, name: '图标', cls: 'el-icon', html: `<svg><use href="#i-${cell.dataset.icon}"/></svg>` });
});

grid.addEventListener('dragstart', e => {
  const cell = e.target.closest('.icon-cell');
  if (!cell) return;
  e.dataTransfer.setData('text/plain', cell.dataset.icon);
  e.dataTransfer.effectAllowed = 'copy';
});

framesEl.addEventListener('dragover', e => {
  if (e.dataTransfer.types.includes('text/plain')) e.preventDefault();
});
framesEl.addEventListener('drop', e => {
  const name = e.dataTransfer.getData('text/plain');
  if (!name || !ICON_SET[name]) return;
  e.preventDefault();
  const frame = $$('.frame').find(f => {
    const r = f.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  });
  if (!frame) return;
  const r = frame.getBoundingClientRect();
  const x = Math.max(0, Math.min(frame.offsetWidth - 28, (e.clientX - r.left) / scale - 14));
  const y = Math.max(0, Math.min(frame.offsetHeight - 28, (e.clientY - r.top) / scale - 14));
  if (!frameOf(selected) || frameOf(selected) !== frame) select(frame);
  insertEl({ w: 28, h: 28, name: '图标', cls: 'el-icon', html: `<svg><use href="#i-${name}"/></svg>`, x, y });
});

/* ---------- copy / prefabs ---------- */
const PREFAB_KEY = 'ui-design-prefabs-v1';
let prefabs = [];
let clipboard = null;

try {
  prefabs = JSON.parse(localStorage.getItem(PREFAB_KEY) || '[]').filter(p => p && p.html);
} catch (err) {
  prefabs = [];
}

function serializeNode(el) {
  const clone = el.cloneNode(true);
  clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  clone.querySelectorAll('[data-id]').forEach(n => n.removeAttribute('data-id'));
  clone.removeAttribute('id');
  clone.removeAttribute('data-id');
  clone.removeAttribute('data-sel');
  clone.removeAttribute('data-name');
  if (clone.style) {
    clone.style.position = 'relative';
    clone.style.left = 'auto';
    clone.style.top = 'auto';
    clone.style.right = 'auto';
    clone.style.bottom = 'auto';
    clone.style.margin = '0';
    clone.style.width = '100%';
    clone.style.height = '100%';
  }
  const fr = frameOf(el);
  let left = el.offsetLeft;
  let top = el.offsetTop;
  if (fr) {
    const er = el.getBoundingClientRect();
    const frr = fr.getBoundingClientRect();
    left = (er.left - frr.left) / scale;
    top = (er.top - frr.top) / scale;
  }
  return {
    name: el.dataset.name || '图层',
    w: Math.round(el.offsetWidth),
    h: Math.round(el.offsetHeight),
    left: Math.round(left),
    top: Math.round(top),
    html: clone.outerHTML
  };
}

function insertSerialized(data, fr, left, top, name) {
  if (!fr) return null;
  const w = Math.max(8, data.w || 100);
  const h = Math.max(8, data.h || 40);
  const x = Math.max(0, Math.min(fr.offsetWidth - w, left));
  const y = Math.max(0, Math.min(fr.offsetHeight - h, top));
  const el = document.createElement('div');
  el.className = 'el';
  el.id = 'el-' + (++elSeq);
  el.setAttribute('data-sel', '');
  el.dataset.id = el.id;
  el.dataset.name = name || data.name || '图层';
  el.dataset.removable = '1';
  el.style.cssText = `left:${Math.round(x)}px;top:${Math.round(y)}px;width:${w}px;height:${h}px`;
  el.innerHTML = data.html;
  fr.appendChild(el);
  prepareTree();
  pushHistory();
  renderLayers();
  select(el);
  return el;
}

function copySelected() {
  if (!selected) { toast('未选中图层'); return false; }
  if (selected.classList.contains('frame')) { toast('画板不能复制'); return false; }
  clipboard = serializeNode(selected);
  clipboard.frame = frameOf(selected);
  clipboard.offset = 0;
  toast('已复制「' + clipboard.name + '」');
  return true;
}

function pasteClipboard() {
  if (!clipboard) { toast('剪贴板为空'); return; }
  const safeFrame = clipboard.frame && document.contains(clipboard.frame) ? clipboard.frame : null;
  const fr = frameOf(selected) || safeFrame || $$('.frame')[0];
  if (!fr) return;
  clipboard.offset += 24;
  let left, top;
  if (safeFrame === fr || clipboard.frame === fr) {
    left = clipboard.left + clipboard.offset;
    top = clipboard.top + clipboard.offset;
  } else {
    left = (fr.offsetWidth - clipboard.w) / 2;
    top = 100 + clipboard.offset;
  }
  insertSerialized(clipboard, fr, left, top, clipboard.name);
  toast('已粘贴');
}

function duplicateSelected() {
  if (!selected) { toast('未选中图层'); return; }
  if (selected.classList.contains('frame')) { toast('画板不能复制'); return; }
  const data = serializeNode(selected);
  const fr = frameOf(selected);
  insertSerialized(data, fr, data.left + 24, data.top + 24, data.name + ' 副本');
  toast('已创建副本');
}

function persistPrefabs() {
  try { localStorage.setItem(PREFAB_KEY, JSON.stringify(prefabs)); } catch (err) {}
}

function saveSelectedPrefab() {
  if (!selected) { toast('未选中图层'); return; }
  if (selected.classList.contains('frame')) { toast('画板不能存为预制件'); return; }
  const data = serializeNode(selected);
  let base = data.name || '预制件';
  let name = base;
  let i = 2;
  while (prefabs.some(p => p.name === name)) name = base + ' ' + i++;
  prefabs.unshift({
    id: 'p-' + Date.now().toString(36),
    name,
    w: data.w,
    h: data.h,
    html: data.html
  });
  persistPrefabs();
  renderPrefabs();
  setTab('prefabs');
  toast('已存为预制件「' + name + '」');
}

function renderPrefabs() {
  const empty = $('#prefabEmpty');
  empty.classList.toggle('hide', prefabs.length > 0);
  $('#prefabGrid').classList.toggle('hide', prefabs.length === 0);
  $('#prefabGrid').innerHTML = prefabs.map(p => {
    const pw = Math.max(1, p.w || 1);
    const ph = Math.max(1, p.h || 1);
    const s = Math.min(88 / pw, 54 / ph, 1);
    return `<div class="prefab-card" data-prefab="${p.id}">
      <button class="prefab-del" data-del="${p.id}" title="删除预制件"><svg><use href="#i-x"/></svg></button>
      <div class="prefab-thumb">
        <div class="prefab-scale-wrap" style="width:${pw * s}px;height:${ph * s}px">
          <div class="prefab-scaled" style="width:${pw}px;height:${ph}px;transform:scale(${s})">${p.html}</div>
        </div>
      </div>
      <div class="prefab-meta"><span class="prefab-name">${escapeHtml(p.name)}</span><span class="prefab-size">${p.w} × ${p.h}</span></div>
    </div>`;
  }).join('');
}

$('#prefabBtn').addEventListener('click', saveSelectedPrefab);

$('#prefabGrid').addEventListener('click', e => {
  const del = e.target.closest('.prefab-del');
  if (del) {
    e.stopPropagation();
    prefabs = prefabs.filter(p => p.id !== del.dataset.del);
    persistPrefabs();
    renderPrefabs();
    toast('已删除预制件');
    return;
  }
  const card = e.target.closest('.prefab-card');
  if (!card) return;
  const p = prefabs.find(x => x.id === card.dataset.prefab);
  if (!p) return;
  const fr = frameOf(selected) || $$('.frame')[0];
  insertSerialized(p, fr, (fr.offsetWidth - p.w) / 2, 100, p.name);
  toast('已放置预制件「' + p.name + '」');
});

/* context menu */
function hideCtx() { ctxMenu.classList.add('hide'); }
function hideDevicePop() { devicePop.classList.add('hide'); }
function showCtx(x, y, el) {
  select(el);
  const pasteItem = ctxMenu.querySelector('[data-act="paste"]');
  pasteItem.classList.toggle('disabled', !clipboard);
  ctxMenu.classList.remove('hide');
  const r = ctxMenu.getBoundingClientRect();
  ctxMenu.style.left = Math.min(x, window.innerWidth - r.width - 8) + 'px';
  ctxMenu.style.top = Math.min(y, window.innerHeight - r.height - 8) + 'px';
}
framesEl.addEventListener('contextmenu', e => {
  const el = e.target.closest('[data-sel]');
  if (!el) return;
  e.preventDefault();
  showCtx(e.clientX, e.clientY, el);
});
layerList.addEventListener('contextmenu', e => {
  const row = e.target.closest('.layer-row');
  if (!row) return;
  const el = document.getElementById(row.dataset.target);
  if (!el) return;
  e.preventDefault();
  showCtx(e.clientX, e.clientY, el);
});
ctxMenu.addEventListener('click', e => {
  const item = e.target.closest('.ctx-item');
  if (!item || item.classList.contains('disabled')) return;
  const act = item.dataset.act;
  hideCtx();
  if (act === 'copy') copySelected();
  if (act === 'paste') pasteClipboard();
  if (act === 'duplicate') duplicateSelected();
  if (act === 'prefab') saveSelectedPrefab();
  if (act === 'delete') $('#delBtn').click();
});
document.addEventListener('pointerdown', e => {
  if (!ctxMenu.classList.contains('hide') && !ctxMenu.contains(e.target)) hideCtx();
  if (!devicePop.classList.contains('hide') && !devicePop.contains(e.target) && !e.target.closest('#addFrameBtn')) hideDevicePop();
}, true);
window.addEventListener('blur', () => { hideCtx(); hideDevicePop(); });

/* ---------- tabs & tools ---------- */
function setTab(name) {
  $$('.seg-btn').forEach(b => b.classList.toggle('is-on', b.dataset.tab === name));
  $$('.tab-body').forEach(p => p.classList.toggle('hide', p.dataset.panel !== name));
}
$$('.seg-btn').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

function setTool(name) {
  $$('.tool[data-tool]').forEach(b => b.classList.toggle('is-active', b.dataset.tool === name));
}
$$('.tool[data-tool]').forEach(btn => {
  btn.addEventListener('click', () => {
    setTool(btn.dataset.tool);
    const t = btn.dataset.tool;
    if (t === 'select') return;
    if (t === 'frame') { addFrame(lastDevice); setTool('select'); }
    if (t === 'shape') {
      insertEl({ w: 120, h: 80, name: '矩形', cls: 'el-rect', html: '' });
      setTool('select');
    }
    if (t === 'text') {
      insertEl({ w: 160, h: 32, name: '文本', cls: 'el-text', html: '文本' });
      setTool('select');
    }
    if (t === 'image') {
      insertEl({ w: 220, h: 140, name: '图片', cls: 'el-img', html: '<svg><use href="#i-image"/></svg>' });
      setTool('select');
    }
    if (t === 'icon') setTab('icons');
    if (t === 'component') setTab('components');
  });
});

/* ---------- preview ---------- */
$('#previewBtn').addEventListener('click', () => {
  const on = docRoot.classList.toggle('preview');
  const btn = $('#previewBtn');
  btn.querySelector('span').textContent = on ? '退出' : '预览';
  btn.querySelector('use').setAttribute('href', on ? '#i-x' : '#i-eye');
  overlay.classList.add('hide');
  setTimeout(() => { fit(); if (!on) updateOverlay(); }, 40);
});

/* ---------- export ---------- */
$('#exportBtn').addEventListener('click', async () => {
  const frame = frameOf(selected) || $$('.frame')[0];
  if (!frame) return;
  try {
    const css = await fetch('styles.css').then(r => r.text());
    const clone = frame.cloneNode(true);
    clone.querySelectorAll('[data-sel]').forEach(n => n.removeAttribute('data-sel'));
    const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(frame.dataset.name)}</title>
<style>${css}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f2f2ef;overflow:auto;padding:40px}
.frame{flex:none;box-shadow:0 0 0 1px rgba(23,23,26,.06),0 12px 40px -14px rgba(23,23,26,.22)}
</style></head><body>${sprite.outerHTML}${clone.outerHTML}</body></html>`;
    const blob = new Blob([html], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (frame.dataset.name || 'design') + '.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('已导出 HTML');
  } catch (err) {
    toast('导出失败');
  }
});

/* ---------- init ---------- */
renderPrefabs();
fit();
renderLayers();
select($$('.frame')[0]);
pushHistory();
window.addEventListener('load', fit);

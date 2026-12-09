const ICONS = window.ICONS;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const sprite = $('#sprite');
sprite.innerHTML = Object.entries(ICONS).map(([n, b]) => `<symbol id="i-${n}" viewBox="0 0 24 24">${b}</symbol>`).join('');
const grid = $('#iconGrid');
grid.innerHTML = Object.keys(ICONS).map(n => `<button class="icon-cell" draggable="true" data-icon="${n}" title="${n}"><svg><use href="#i-${n}"/></svg></button>`).join('');

const framesEl = $('#frames');
const scene = $('#scene');
const sceneWrap = $('#sceneWrap');
const canvasView = $('#canvasView');
const canvas = $('#canvas');
const layerList = $('#layerList');
const overlay = $('#selOverlay');
const sizeTag = $('#sizeTag');
const toastEl = $('#toast');
const ctxMenu = $('#ctxMenu');
const devicePop = $('#devicePop');
const shortcutMask = $('#shortcutMask');
const docRoot = document.body;

let scale = 1;
let panX = 0, panY = 0;
let selected = null;
let history = [];
let hIndex = -1;
let frameSeq = 1, elSeq = 0, nodeSeq = 0;
let drag = null, resizing = null, panning = null, dropEl = null;
let spaceDown = false;
let clipboard = null;
let lastDevice = 'phone';
const collapsed = new Set();

const DEVICES = {
  phone: { name: '手机', w: 390, h: 844 },
  tablet: { name: '平板', w: 768, h: 1024 },
  desktop: { name: '电脑', w: 1440, h: 900 }
};
const SCENE_KEY = 'ui-design-scene-v2';
const PREFAB_KEY = 'ui-design-prefabs-v2';
const FILLS = ['#FFFFFF', '#F7F7F4', '#1B1B1E', '#1F6FEB', '#3AA274', '#D29A3A', '#D2697A'];
const TEXTS = ['#FFFFFF', '#17171A', '#3D3D39', '#8A8A83', '#1F6FEB', '#3AA274', '#D29A3A', '#D2697A'];
const BG_COLORS = ['#FFFFFF', '#F7F7F4', '#F2F2EF', '#1B1B1E', '#EEF3FD', '#E8F3EE', '#FBF0E4', '#F7E9EC'];
const CUSTOM_KEY = 'ui-design-colors-v1';
let customColors = [];
try {
  customColors = (JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]') || [])
    .filter(c => /^#[0-9a-f]{6}$/i.test(c)).map(c => c.toUpperCase());
} catch (e) { customColors = []; }
let prefabs = [];
try { prefabs = JSON.parse(localStorage.getItem(PREFAB_KEY) || '[]').filter(p => p && p.html); } catch (e) { prefabs = []; }

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => toastEl.classList.remove('on'), 1600);
}
const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const frameOf = el => el && (el.classList.contains('frame') ? el : el.closest('.frame'));
const artboardOf = el => (!el ? $$('.frame')[0] || null : el.classList.contains('frame') ? el : frameOf(el));
const NON_CONTAINER = new Set(['SPAN', 'BUTTON', 'P', 'H1', 'H2', 'H3', 'STRONG', 'EM', 'LABEL', 'A', 'IMG', 'SVG', 'USE', 'PATH', 'I', 'KBD', 'INPUT', 'TEXTAREA', 'SELECT']);

function isContainer(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.classList.contains('frame')) return true;
  if (el.classList.contains('sel-overlay') || el.classList.contains('frame-label')) return false;
  if (NON_CONTAINER.has(el.tagName)) return false;
  return el.children.length > 0;
}
function nearestContainer(el) {
  let n = el;
  while (n && n !== framesEl) {
    if (isContainer(n)) return n;
    n = n.parentElement;
  }
  return null;
}
function ensurePositioned(el) {
  if (!el) return;
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
}
function designSize(el) {
  const r = el.getBoundingClientRect();
  return { w: r.width / scale, h: r.height / scale };
}
const DROP_CLASSES = ['frame', 'kit-card', 'kit-head', 'ui-card', 'ui-nav', 'ui-modal', 'el'];
function isDropContainer(el) {
  return !!el && DROP_CLASSES.some(c => el.classList.contains(c));
}
function nearestDropContainer(el) {
  let n = el;
  while (n && n !== framesEl) {
    if (isDropContainer(n)) return n;
    n = n.parentElement;
  }
  return frameOf(el) || $$('.frame')[0] || null;
}
function insertionTarget() {
  if (!selected) return $$('.frame')[0] || null;
  return nearestDropContainer(selected);
}
function containerAtPoint(x, y, exclude) {
  if (!document.elementsFromPoint) return null;
  const old = exclude ? exclude.style.pointerEvents : '';
  if (exclude) exclude.style.pointerEvents = 'none';
  const nodes = document.elementsFromPoint(x, y);
  if (exclude) exclude.style.pointerEvents = old;
  for (const n of nodes) {
    if (!(n instanceof HTMLElement)) continue;
    if (n.closest('.sel-overlay')) continue;
    if (!framesEl.contains(n)) continue;
    if (exclude && (n === exclude || exclude.contains(n))) continue;
    if (!frameOf(n)) continue;
    if (isDropContainer(n)) return n;
  }
  return null;
}
function reparentElement(el, target) {
  if (!el || !target || el === target || el.contains(target)) return false;
  target = isDropContainer(target) ? target : nearestDropContainer(target);
  if (!target || el === target || el.contains(target)) return false;
  if (el.parentElement === target) return false;
  const before = el.getBoundingClientRect();
  const w = before.width / scale, h = before.height / scale;
  ensurePositioned(target);
  target.appendChild(el);
  el.style.position = 'absolute';
  el.style.left = '0px';
  el.style.top = '0px';
  el.style.width = w + 'px';
  el.style.height = h + 'px';
  el.style.margin = '0';
  el.style.transform = 'none';
  delete el.dataset.tx;
  delete el.dataset.ty;
  const after = el.getBoundingClientRect();
  el.style.left = (before.left - after.left) / scale + 'px';
  el.style.top = (before.top - after.top) / scale + 'px';
  let p = target;
  while (p && p !== framesEl) { if (p.id) collapsed.delete(p.id); p = p.parentElement; }
  setDropTarget(null);
  $$('.dragging').forEach(n => n.classList.remove('dragging'));
  pushHistory();
  renderLayers();
  select(el);
  updateOverlay();
  toast('已移入「' + (target.dataset.name || '画板') + '」');
  return true;
}

/* history + persistence */
function persistScene() {
  try { localStorage.setItem(SCENE_KEY, framesEl.innerHTML); } catch (e) {}
}
function pushHistory() {
  const s = framesEl.innerHTML;
  if (history[hIndex] !== s) {
    history = history.slice(0, hIndex + 1);
    history.push(s);
    if (history.length > 50) history.shift();
    hIndex = history.length - 1;
  }
  persistScene();
}
function syncSeq() {
  frameSeq = Math.max(1, ...$$('.frame').map(f => parseInt(f.id.replace('f', ''), 10) || 0));
  elSeq = Math.max(0, ...$$('[id^="el-"]').map(e => parseInt(e.id.replace('el-', ''), 10) || 0));
  nodeSeq = Math.max(0, ...$$('[id^="nd-"]').map(e => parseInt(e.id.replace('nd-', ''), 10) || 0));
}
function restoreState() {
  framesEl.innerHTML = history[hIndex];
  syncSeq();
  updateFrameLabels();
  renderLayers();
  selected = null;
  fit();
  select($$('.frame')[0]);
  persistScene();
}
function undo() { if (hIndex > 0) { hIndex--; restoreState(); toast('已撤销'); } }
function redo() { if (hIndex < history.length - 1) { hIndex++; restoreState(); toast('已重做'); } }

/* layers */
const NAME_MAP = {
  'kit-head': '标题区', 'kit-card': '卡片', 'kc-head': '卡片标题', 'kh-right': '操作区', 'kh-left': '标题信息',
  'kh-meta': '说明', 'type-list': '文本列表', 'type-row': '文本行', 'color-grid': '色板', 'swatch': '色块',
  'sw-fill': '填充', 'btn-row': '按钮组', 'ui-field': '输入框', 'ui-switch': '开关', 'ui-check': '复选框',
  'control-row': '控件行', 'avatar-stack': '头像组', 'ui-avatars': '头像组', 'progress': '进度条',
  'icon-kit': '图标网格', 'ic': '图标', 'ui-card': '卡片', 'uc-head': '卡片头部', 'uc-foot': '卡片底部',
  'ui-nav': '导航栏', 'ui-search': '搜索框', 'ui-modal': '弹窗', 'um-foot': '操作区', 'chart': '图表',
  'ui-img': '图片', 'uit-center': '居中容器'
};
const SKIP_TAGS = new Set(['svg', 'use', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'i', 'kbd', 's', 'br']);
const isLayerNode = el => !SKIP_TAGS.has(el.tagName.toLowerCase()) && !el.classList.contains('dot');
const layerChildren = el => [...el.children].filter(isLayerNode);

function inferName(el) {
  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (el.children.length === 0 && text) return text.length > 16 ? text.slice(0, 16) + '…' : text;
  for (const c in NAME_MAP) if (el.classList.contains(c)) return NAME_MAP[c];
  if (text && text.length <= 12) return text;
  return '容器';
}

function prepareTree() {
  $$('.frame', framesEl).forEach(f => {
    const walk = el => {
      [...el.children].forEach(c => {
        if (!isLayerNode(c)) return;
        if (!c.id) c.id = 'nd-' + (++nodeSeq);
        if (!c.dataset.name) c.dataset.name = inferName(c);
        if (!c.hasAttribute('data-sel')) c.setAttribute('data-sel', '');
        walk(c);
      });
    };
    walk(f);
  });
}

function iconFor(el) {
  if (el.classList.contains('frame')) return 'frame';
  if (el.classList.contains('kit-head')) return 'type';
  if (el.classList.contains('kit-card')) return 'layers';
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
}

function renderNode(el, depth) {
  const kids = layerChildren(el);
  const hasKids = kids.length > 0;
  const closed = collapsed.has(el.id);
  const hidden = el.style.visibility === 'hidden';
  let out = `<div class="layer-row ${el === selected ? 'is-on' : ''} ${el.classList.contains('frame') ? 'is-frame' : ''}" data-target="${el.id}" style="--d:${depth}" draggable="true">
    <button class="lr-chev ${hasKids ? '' : 'empty'}" data-toggle="${el.id}" title="展开 / 折叠"><svg class="${closed ? 'closed' : ''}"><use href="#i-chevron-down"/></svg></button>
    <svg class="lr-icon"><use href="#i-${iconFor(el)}"/></svg>
    <span class="lr-name" title="双击重命名">${escapeHtml(el.dataset.name || '图层')}</span>
    <button class="lr-eye ${hidden ? 'off' : ''}" data-eye="${el.id}" title="显示 / 隐藏"><svg><use href="#i-eye"/></svg></button>
  </div>`;
  if (hasKids && !closed) out += kids.map(k => renderNode(k, depth + 1)).join('');
  return out;
}

function renderLayers() {
  prepareTree();
  layerList.innerHTML = $$('.frame', framesEl).map(f => renderNode(f, 0)).join('');
}

function collapseAllLayers() {
  $$('.frame', framesEl).forEach(f => {
    if (layerChildren(f).length) collapsed.add(f.id);
    const walk = el => layerChildren(el).forEach(c => {
      if (layerChildren(c).length) collapsed.add(c.id);
      walk(c);
    });
    walk(f);
  });
}

function updateLayerHighlight() {
  const rows = $$('.layer-row', layerList);
  const hasSelectedRow = !!(selected && rows.some(r => r.dataset.target === selected.id));
  rows.forEach(r => {
    const el = document.getElementById(r.dataset.target);
    const on = hasSelectedRow
      ? el === selected
      : !!(el && el !== selected && el.contains(selected));
    r.classList.toggle('is-on', on);
  });
  const fr = frameOf(selected);
  $$('.frame-wrap').forEach(w => w.classList.toggle('is-active', w.querySelector('.frame') === fr));
}

/* selection */
function select(el, mark = true) {
  if (!el) return;
  selected = el;
  updateInspector();
  updateLayerHighlight();
  updateOverlay();
}

function updateOverlay() {
  if (!selected || docRoot.classList.contains('preview')) { overlay.classList.add('hide'); return; }
  const sr = selected.getBoundingClientRect();
  const cr = scene.getBoundingClientRect();
  overlay.classList.remove('hide');
  overlay.style.left = (sr.left - cr.left) / scale + 'px';
  overlay.style.top = (sr.top - cr.top) / scale + 'px';
  overlay.style.width = sr.width / scale + 'px';
  overlay.style.height = sr.height / scale + 'px';
  sizeTag.textContent = `${Math.round(sr.width / scale)} × ${Math.round(sr.height / scale)}`;
  sizeTag.classList.toggle('hide', selected.classList.contains('frame'));
  overlay.classList.toggle('frame-sel', selected.classList.contains('frame'));
}

/* transform drag */
framesEl.addEventListener('pointerdown', e => {
  if (e.button !== 0 || docRoot.classList.contains('preview') || spaceDown) return;
  const el = e.target.closest('[data-sel]');
  if (!el) return;
  select(el);
  if (el.classList.contains('frame')) return;
  if (e.target.closest('[contenteditable="true"]')) return;
  const cs = getComputedStyle(el);
  const isStatic = cs.position === 'static';
  if (isStatic && cs.display === 'inline') el.style.display = 'inline-block';
  drag = {
    el, startX: e.clientX, startY: e.clientY, moved: false, isStatic,
    left: parseFloat(cs.left) || el.offsetLeft,
    top: parseFloat(cs.top) || el.offsetTop,
    tx: parseFloat(el.dataset.tx) || 0,
    ty: parseFloat(el.dataset.ty) || 0,
    drop: null
  };
  el.classList.add('dragging');
  el.setPointerCapture?.(e.pointerId);
});

function setDropTarget(el) {
  if (dropEl === el) return;
  if (dropEl) dropEl.classList.remove('drop-target');
  dropEl = el;
  if (el) el.classList.add('drop-target');
}

window.addEventListener('pointermove', e => {
  if (panning) {
    panX = panning.panX + (e.clientX - panning.x);
    panY = panning.panY + (e.clientY - panning.y);
    applyPan();
    return;
  }
  if (resizing) {
    const dx = (e.clientX - resizing.startX) / scale;
    const dy = (e.clientY - resizing.startY) / scale;
    const h = resizing.handle;
    let L = resizing.left, T = resizing.top, W = resizing.w, H = resizing.h;
    if (h.includes('e')) W = resizing.w + dx;
    if (h.includes('s')) H = resizing.h + dy;
    if (h.includes('w')) { W = resizing.w - dx; L = resizing.left + dx; }
    if (h.includes('n')) { H = resizing.h - dy; T = resizing.top + dy; }
    W = Math.max(16, Math.round(W)); H = Math.max(16, Math.round(H));
    resizing.el.style.width = W + 'px';
    resizing.el.style.height = H + 'px';
    if (!resizing.isFrame && !resizing.isStatic) {
      resizing.el.style.left = L + 'px';
      resizing.el.style.top = T + 'px';
    }
    resizing.moved = Math.abs(dx) > 1 || Math.abs(dy) > 1;
    updateOverlay();
    return;
  }
  if (!drag) return;
  const dx = (e.clientX - drag.startX) / scale;
  const dy = (e.clientY - drag.startY) / scale;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) drag.moved = true;
  if (drag.isStatic) {
    let tx = drag.tx + dx, ty = drag.ty + dy;
    if (!e.altKey) { tx = Math.round(tx / 4) * 4; ty = Math.round(ty / 4) * 4; }
    drag.el.dataset.tx = tx;
    drag.el.dataset.ty = ty;
    drag.el.style.transform = `translate(${tx}px,${ty}px)`;
  } else {
    let left = drag.left + dx, top = drag.top + dy;
    if (!e.altKey) { left = Math.round(left / 4) * 4; top = Math.round(top / 4) * 4; }
    drag.el.style.left = left + 'px';
    drag.el.style.top = top + 'px';
  }
  const target = containerAtPoint(e.clientX, e.clientY, drag.el);
  const valid = target && target !== drag.el.parentElement && !drag.el.contains(target) ? target : null;
  drag.drop = valid;
  setDropTarget(valid);
  updateOverlay();
});

window.addEventListener('pointerup', () => {
  if (panning) { panning = null; canvas.classList.remove('panning'); }
  if (resizing) {
    if (resizing.moved) {
      updateFrameLabels();
      if (resizing.isFrame) { fit(); }
      pushHistory();
      updateInspector();
    }
    resizing = null;
  }
  if (drag) {
    drag.el.classList.remove('dragging');
    if (drag.moved) {
      if (!(drag.drop && reparentElement(drag.el, drag.drop))) {
        pushHistory();
        updateInspector();
      }
    }
    drag = null;
  }
  setDropTarget(null);
});

overlay.addEventListener('pointerdown', e => {
  const h = e.target.closest('.handle');
  if (!h || !selected) return;
  e.preventDefault(); e.stopPropagation();
  const isFrame = selected.classList.contains('frame');
  if (isFrame && h.dataset.h !== 'se') return;
  const cs = getComputedStyle(selected);
  if (cs.position === 'static' && cs.display === 'inline') selected.style.display = 'inline-block';
  resizing = {
    el: selected, handle: h.dataset.h, isFrame,
    isStatic: cs.position === 'static',
    startX: e.clientX, startY: e.clientY,
    left: selected.offsetLeft, top: selected.offsetTop,
    w: selected.offsetWidth, h: selected.offsetHeight, moved: false
  };
});

/* canvas pan / zoom */
function applyPan() {
  sceneWrap.style.left = panX + 'px';
  sceneWrap.style.top = panY + 'px';
}
function naturalSceneSize() {
  const fs = $$('.frame', framesEl);
  if (!fs.length) return { w: 0, h: 0 };
  const z = parseFloat(scene.style.zoom) || 1;
  const sc = getComputedStyle(scene);
  const fc = getComputedStyle(framesEl);
  const padX = parseFloat(sc.paddingLeft) + parseFloat(sc.paddingRight);
  const padY = parseFloat(sc.paddingTop) + parseFloat(sc.paddingBottom);
  const gap = parseFloat(fc.columnGap) || 0;
  const rects = fs.map(f => f.getBoundingClientRect());
  const totalW = rects.reduce((a, r) => a + r.width / z, 0) + gap * (fs.length - 1);
  const maxH = Math.max(...rects.map(r => r.height / z));
  const label = $('.frame-label', framesEl);
  const labelH = label ? label.getBoundingClientRect().height / z : 0;
  return { w: totalW + padX, h: maxH + labelH + padY };
}
function updateSceneSize() {
  const { w, h } = naturalSceneSize();
  sceneWrap.style.width = w * scale + 'px';
  sceneWrap.style.height = h * scale + 'px';
}
function applyScale() {
  scene.style.zoom = scale;
  updateSceneSize();
  applyPan();
  $('#zoomVal').textContent = Math.round(scale * 100) + '%';
  updateOverlay();
}
function fit() {
  scene.style.zoom = '1';
  const { w, h } = naturalSceneSize();
  if (!w || !h) return;
  const s = Math.min((canvasView.clientWidth - 32) / w, (canvasView.clientHeight - 32) / h, 1.15);
  scale = Math.max(0.2, Math.round(s * 100) / 100);
  panX = 0; panY = 0;
  applyScale();
}
function initialView() {
  scene.style.zoom = '1';
  const { w, h } = naturalSceneSize();
  if (!w || !h) return;
  const s = Math.min((canvasView.clientWidth - 32) / w, (canvasView.clientHeight - 32) / h, 1.15);
  if (s < 0.8) {
    scale = 1;
    panX = 0; panY = 0;
    applyScale();
    const vr = canvasView.getBoundingClientRect();
    const r = sceneWrap.getBoundingClientRect();
    panX = 24 - (r.left - vr.left);
    panY = 24 - (r.top - vr.top);
    applyPan();
  } else {
    fit();
  }
}
function zoomAt(cx, cy, factor) {
  const ns = Math.min(2.5, Math.max(0.2, scale * factor));
  if (Math.abs(ns - scale) < 0.001) return;
  const r = sceneWrap.getBoundingClientRect();
  const dx = (cx - r.left) / scale;
  const dy = (cy - r.top) / scale;
  scale = ns;
  applyScale();
  const nr = sceneWrap.getBoundingClientRect();
  panX += cx - (nr.left + dx * ns);
  panY += cy - (nr.top + dy * ns);
  applyPan();
  updateOverlay();
}
function zoomCenter(factor) {
  const r = canvasView.getBoundingClientRect();
  zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor);
}
$('#zoomIn').addEventListener('click', () => zoomCenter(1.15));
$('#zoomOut').addEventListener('click', () => zoomCenter(1 / 1.15));
$('#fitBtn').addEventListener('click', fit);
canvasView.addEventListener('wheel', e => {
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.1 : 1 / 1.1);
}, { passive: false });

canvasView.addEventListener('pointerdown', e => {
  const blank = !e.target.closest('.frame') && !e.target.closest('.frame-label') && !e.target.closest('.sel-overlay');
  if (e.button === 1 || spaceDown || (e.button === 0 && blank)) {
    e.preventDefault(); e.stopPropagation();
    panning = { x: e.clientX, y: e.clientY, panX, panY };
    canvas.classList.add('panning');
    canvasView.setPointerCapture?.(e.pointerId);
  }
}, true);

document.addEventListener('keydown', e => {
  const t = e.target;
  const editing = t.isContentEditable || t.getAttribute?.('contenteditable') === 'true' || /INPUT|SELECT|TEXTAREA/.test(t.tagName);
  if (e.code === 'Space' && !editing && !/BUTTON|A/.test(t.tagName)) { spaceDown = true; e.preventDefault(); }
  if (editing) return;
  if (!shortcutMask.classList.contains('hide')) {
    if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); closeShortcuts(); }
    return;
  }
  const k = e.key.toLowerCase();
  const mod = e.metaKey || e.ctrlKey;
  if ((e.key === 'Backspace' || e.key === 'Delete')) { e.preventDefault(); deleteSelected(); }
  if (e.key === 'Escape') { hideCtx(); hideDevicePop(); closeShortcuts(); select($$('.frame')[0]); }
  if (e.key === 'F2') { e.preventDefault(); renameSelected(); }
  if (e.key === '?') { e.preventDefault(); openShortcuts(); }
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'c') { e.preventDefault(); copySelected(); return; }
  if (mod && k === 'v') { e.preventDefault(); pasteClipboard(); return; }
  if (mod && k === 'x') {
    e.preventDefault();
    if (selected && !selected.classList.contains('frame')) { copySelected(); deleteSelected(); toast('已剪切'); }
    return;
  }
  if (mod && k === 'd') { e.preventDefault(); duplicateSelected(); return; }
  if (mod && k === 's') { e.preventDefault(); persistScene(); toast('已保存'); return; }
  if (mod && k === 'e') { e.preventDefault(); $('#exportBtn').click(); return; }
  if (mod && k === '0') { e.preventDefault(); fit(); return; }
  if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); zoomCenter(1.15); return; }
  if (mod && e.key === '-') { e.preventDefault(); zoomCenter(1 / 1.15); return; }
  if (!mod && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && selected && !selected.classList.contains('frame')) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    nudgeSelected(dx, dy);
    return;
  }
  if (!mod) {
    const map = { v: 'select', f: 'frame', r: 'shape', t: 'text', i: 'icon' };
    if (map[k]) $(`.tool[data-tool="${map[k]}"]`)?.click();
  }
});
function nudgeSelected(dx, dy) {
  if (!selected || selected.classList.contains('frame')) return;
  const cs = getComputedStyle(selected);
  if (cs.position === 'static') {
    if (cs.display === 'inline') selected.style.display = 'inline-block';
    const tx = (parseFloat(selected.dataset.tx) || 0) + dx;
    const ty = (parseFloat(selected.dataset.ty) || 0) + dy;
    selected.dataset.tx = tx;
    selected.dataset.ty = ty;
    selected.style.transform = `translate(${tx}px,${ty}px)`;
  } else {
    selected.style.left = ((parseFloat(cs.left) || selected.offsetLeft) + dx) + 'px';
    selected.style.top = ((parseFloat(cs.top) || selected.offsetTop) + dy) + 'px';
  }
  updateOverlay();
  updateInspector();
  pushHistory();
}
function openShortcuts() { shortcutMask.classList.remove('hide'); }
function closeShortcuts() { shortcutMask.classList.add('hide'); }
$('#shortcutBtn').addEventListener('click', openShortcuts);
$('#closeShortcuts').addEventListener('click', closeShortcuts);
shortcutMask.addEventListener('click', e => { if (e.target === shortcutMask) closeShortcuts(); });
document.addEventListener('keyup', e => { if (e.code === 'Space') spaceDown = false; });
window.addEventListener('blur', () => { spaceDown = false; hideCtx(); hideDevicePop(); });

/* text editing */
document.addEventListener('dblclick', e => {
  if (docRoot.classList.contains('preview')) return;
  const t = e.target.closest('h1,h2,h3,p,span,strong,em,button,div,a,label');
  if (!t || !framesEl.contains(t)) return;
  if (t.classList.contains('frame') || t.classList.contains('kit-card') || t.classList.contains('kit-head') || t.classList.contains('ui-card') || t.classList.contains('ui-modal') || t.classList.contains('type-list') || t.classList.contains('color-grid') || t.classList.contains('icon-kit')) return;
  const tag = t.tagName;
  const leafText = t.children.length === 0 && (t.textContent || '').trim();
  if (!['H1', 'H2', 'H3', 'P'].includes(tag) && !leafText) return;
  t.dataset.editOld = (t.textContent || '').trim();
  t.dataset.editing = '1';
  t.setAttribute('contenteditable', 'true');
  t.focus();
  const range = document.createRange();
  range.selectNodeContents(t);
  const s = getSelection();
  s.removeAllRanges(); s.addRange(range);
});
document.addEventListener('focusout', e => {
  const t = e.target;
  if (t.dataset?.editing !== '1' || !framesEl.contains(t)) return;
  t.removeAttribute('contenteditable');
  t.contentEditable = 'false';
  delete t.dataset.editing;
  const nv = (t.textContent || '').replace(/\s+/g, ' ').trim();
  if (t.dataset.editOld && t.dataset.name === t.dataset.editOld && nv) t.dataset.name = nv.slice(0, 16);
  delete t.dataset.editOld;
  renderLayers();
  if (t === selected) { updateInspector(); updateOverlay(); }
  pushHistory();
});

/* layer interactions */
layerList.addEventListener('click', e => {
  const chev = e.target.closest('.lr-chev');
  if (chev && !chev.classList.contains('empty')) {
    e.stopPropagation();
    const id = chev.dataset.toggle;
    if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
    const top = layerList.scrollTop;
    renderLayers(); updateLayerHighlight(); layerList.scrollTop = top;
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
layerList.addEventListener('dblclick', e => {
  const row = e.target.closest('.layer-row');
  if (!row) return;
  const el = document.getElementById(row.dataset.target);
  if (el) { select(el); renameSelected(); }
});
layerList.addEventListener('contextmenu', e => {
  const row = e.target.closest('.layer-row');
  if (!row) return;
  const el = document.getElementById(row.dataset.target);
  if (!el) return;
  e.preventDefault();
  showCtx(e.clientX, e.clientY, el);
});
layerList.addEventListener('dragstart', e => {
  const row = e.target.closest('.layer-row');
  if (!row) { e.preventDefault(); return; }
  if (e.target.closest('button')) { e.preventDefault(); return; }
  e.dataTransfer.setData('text/plain', 'layer:' + row.dataset.target);
  e.dataTransfer.effectAllowed = 'move';
  row.classList.add('dragging');
});
layerList.addEventListener('dragend', () => {
  $$('.layer-row.dragging,.layer-row.drop-over').forEach(r => r.classList.remove('dragging', 'drop-over'));
});
layerList.addEventListener('dragover', e => {
  const row = e.target.closest('.layer-row');
  if (!row) return;
  e.preventDefault();
  $$('.layer-row.drop-over').forEach(r => r.classList.remove('drop-over'));
  row.classList.add('drop-over');
});
layerList.addEventListener('dragleave', e => {
  if (e.target.closest('.layer-row')) e.target.closest('.layer-row').classList.remove('drop-over');
});
layerList.addEventListener('drop', e => {
  const row = e.target.closest('.layer-row');
  const data = e.dataTransfer.getData('text/plain');
  if (!row || !data.startsWith('layer:')) return;
  e.preventDefault();
  const dragged = document.getElementById(data.slice(6));
  const target = document.getElementById(row.dataset.target);
  const parent = target ? nearestDropContainer(target) : null;
  if (dragged && parent) reparentElement(dragged, parent);
  $$('.layer-row.drop-over').forEach(r => r.classList.remove('drop-over'));
});

/* inspector */
const selName = $('#selName');
const selPath = $('#selPath');
const fillHex = $('#fillHex');
const fillChip = $('#fillChip');
const bgHex = $('#bgHex');
const bgChip = $('#bgChip');
const bgPicker = $('#bgPicker');
const fillPicker = $('#fillPicker');
const textPicker = $('#textPicker');
const textHex = $('#textHex');
const textChip = $('#textChip');
const bgSwatches = $('#bgSwatches');
const fillSwatches = $('#fillSwatches');
const textSwatches = $('#textSwatches');
const fFont = $('#fFont');
const fWeight = $('#fWeight');
const radiusRange = $('#radiusRange');
const borderWidth = $('#borderWidth');
const borderStyle = $('#borderStyle');
const borderHex = $('#borderHex');
const borderChip = $('#borderChip');
const borderPicker = $('#borderPicker');

function persistColors() {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(customColors)); } catch (e) {}
}
function renderSwatches() {
  const build = (base) => [...new Set([...customColors, ...base])].map(c =>
    `<button class="sw ${customColors.includes(c) && !base.includes(c) ? 'custom' : ''}" data-color="${c}" style="background:${c}" title="${c} · 右键取消固定"></button>`
  ).join('');
  fillSwatches.innerHTML = build(FILLS);
  textSwatches.innerHTML = build(TEXTS);
  bgSwatches.innerHTML = build(BG_COLORS);
}
function pinColor(hex) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return;
  const v = hex.toUpperCase();
  if (customColors.includes(v)) return;
  customColors.unshift(v);
  persistColors();
  renderSwatches();
  updateInspector();
}
renderSwatches();

function toHex(rgb) {
  const m = rgb.match(/[\d.]+/g);
  if (!m) return null;
  if (m.length > 3 && parseFloat(m[3]) === 0) return null;
  return '#' + m.slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function syncArtboard() {
  const fr = artboardOf(selected);
  if (!fr) return;
  const bg = toHex(getComputedStyle(fr).backgroundColor) || '#FFFFFF';
  bgHex.value = bg;
  bgChip.style.background = bg === '—' ? 'transparent' : bg;
  bgPicker.value = bg === '—' ? '#FFFFFF' : bg;
  $$('.sw', bgSwatches).forEach(b => b.classList.toggle('is-on', b.dataset.color.toUpperCase() === bg.toUpperCase()));
  const w = fr.offsetWidth, h = fr.offsetHeight;
  $$('.device-btn').forEach(b => { const d = DEVICES[b.dataset.device]; b.classList.toggle('is-on', d.w === w && d.h === h); });
}

function updateInspector() {
  if (!selected) return;
  const el = selected;
  const cs = getComputedStyle(el);
  const isFrame = el.classList.contains('frame');
  const name = el.dataset.name || '图层';
  const fr = frameOf(el);
  selName.value = name;
  selPath.textContent = isFrame ? `页面 1 / ${name}` : `页面 1 / ${fr.dataset.name} / ${name}`;
  $('#deviceSection').classList.toggle('hide', !isFrame);
  $('#bgSection').classList.toggle('hide', !isFrame);
  $('#fillSection').classList.toggle('hide', isFrame);
  $('#textSection').classList.toggle('hide', isFrame);

  $('#fWidth').value = Math.round(el.offsetWidth);
  $('#fHeight').value = Math.round(el.offsetHeight);
  const tx = parseFloat(el.dataset.tx) || 0, ty = parseFloat(el.dataset.ty) || 0;
  $('#fX').value = Math.round(el.offsetLeft + tx);
  $('#fY').value = Math.round(el.offsetTop + ty);
  $('#fX').disabled = $('#fY').disabled = isFrame;

  const r = Math.round(parseFloat(cs.borderTopLeftRadius) || 0);
  radiusRange.value = Math.min(32, r);
  $('#radiusVal').textContent = r;

  const bg = toHex(cs.backgroundColor);
  fillHex.value = bg || '—';
  fillChip.style.background = bg || 'transparent';
  fillPicker.value = bg && bg !== '—' ? bg : '#FFFFFF';
  $$('.sw', fillSwatches).forEach(b => b.classList.toggle('is-on', b.dataset.color.toUpperCase() === (bg || '').toUpperCase()));

  const bw = Math.round(parseFloat(cs.borderTopWidth) || 0);
  const bs = cs.borderTopStyle === 'none' ? 'solid' : cs.borderTopStyle;
  const bc = bw > 0 ? (toHex(cs.borderTopColor) || '#E6E6E0') : '#E6E6E0';
  borderWidth.value = bw;
  borderStyle.value = ['solid', 'dashed', 'dotted'].includes(bs) ? bs : 'solid';
  borderHex.value = bc;
  borderChip.style.background = bc;
  borderPicker.value = bc === '—' ? '#E6E6E0' : bc;
  $('#borderVal').textContent = bw;

  fFont.value = Math.round(parseFloat(cs.fontSize) || 12);
  fWeight.value = String(Math.round(parseFloat(cs.fontWeight) / 100) * 100);
  const fg = toHex(cs.color);
  textHex.value = fg || '—';
  textChip.style.background = fg || 'transparent';
  textPicker.value = fg && fg !== '—' ? fg : '#17171A';
  $$('.sw', textSwatches).forEach(b => b.classList.toggle('is-on', b.dataset.color.toUpperCase() === (fg || '').toUpperCase()));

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
  updateOverlay(); syncArtboard(); pushHistory();
});
$('#fHeight').addEventListener('change', e => {
  if (!selected) return;
  selected.style.height = Math.max(8, +e.target.value) + 'px';
  if (selected.classList.contains('frame')) { updateFrameLabels(); updateSceneSize(); }
  updateOverlay(); syncArtboard(); pushHistory();
});
$('#fX').addEventListener('change', e => {
  if (!selected || selected.classList.contains('frame')) return;
  const v = +e.target.value;
  if (getComputedStyle(selected).position === 'static') {
    if (getComputedStyle(selected).display === 'inline') selected.style.display = 'inline-block';
    selected.dataset.tx = v - selected.offsetLeft;
    selected.style.transform = `translate(${selected.dataset.tx || 0}px, ${selected.dataset.ty || 0}px)`;
  } else {
    selected.style.left = v + 'px';
  }
  updateOverlay(); pushHistory();
});
$('#fY').addEventListener('change', e => {
  if (!selected || selected.classList.contains('frame')) return;
  const v = +e.target.value;
  if (getComputedStyle(selected).position === 'static') {
    if (getComputedStyle(selected).display === 'inline') selected.style.display = 'inline-block';
    selected.dataset.ty = v - selected.offsetTop;
    selected.style.transform = `translate(${selected.dataset.tx || 0}px, ${selected.dataset.ty || 0}px)`;
  } else {
    selected.style.top = v + 'px';
  }
  updateOverlay(); pushHistory();
});
radiusRange.addEventListener('input', e => {
  if (!selected) return;
  selected.style.borderRadius = e.target.value + 'px';
  $('#radiusVal').textContent = e.target.value;
});
radiusRange.addEventListener('change', pushHistory);
$('#opacityRange').addEventListener('input', e => {
  if (!selected) return;
  selected.style.opacity = e.target.value / 100;
  $('#opacityVal').textContent = e.target.value + '%';
});
$('#opacityRange').addEventListener('change', pushHistory);
fillHex.addEventListener('change', e => {
  if (!selected) return;
  let v = e.target.value.trim();
  if (!v.startsWith('#')) v = '#' + v;
  if (!/^#[0-9a-fA-F]{6}$/.test(v)) { toast('颜色格式无效'); return; }
  selected.style.backgroundColor = v;
  fillChip.style.background = v;
  fillPicker.value = v;
  $$('.sw', fillSwatches).forEach(b => b.classList.toggle('is-on', b.dataset.color.toUpperCase() === v.toUpperCase()));
  pinColor(v);
  pushHistory(); syncArtboard();
});
fillSwatches.addEventListener('click', e => {
  const b = e.target.closest('.sw');
  if (!b || !selected) return;
  selected.style.backgroundColor = b.dataset.color;
  fillHex.value = b.dataset.color;
  fillChip.style.background = b.dataset.color;
  $$('.sw', fillSwatches).forEach(n => n.classList.remove('is-on'));
  b.classList.add('is-on');
  pushHistory(); syncArtboard();
});
textSwatches.addEventListener('click', e => {
  const b = e.target.closest('.sw');
  if (!b || !selected) return;
  selected.style.color = b.dataset.color;
  $$('.sw', textSwatches).forEach(n => n.classList.remove('is-on'));
  b.classList.add('is-on');
  pushHistory();
});
fFont.addEventListener('change', e => { if (selected) { selected.style.fontSize = e.target.value + 'px'; pushHistory(); } });
fWeight.addEventListener('change', e => { if (selected) { selected.style.fontWeight = e.target.value; pushHistory(); } });
$$('.align-row button').forEach(b => b.addEventListener('click', () => {
  if (!selected) return;
  selected.style.textAlign = b.dataset.align;
  $$('.align-row button').forEach(n => n.classList.toggle('is-on', n === b));
  pushHistory();
}));
$('#delBtn').addEventListener('click', deleteSelected);
$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);

function commitRename() {
  if (!selected) return;
  const v = selName.value.trim();
  if (!v) { selName.value = selected.dataset.name || ''; return; }
  if (v === selected.dataset.name) return;
  selected.dataset.name = v;
  if (selected.classList.contains('frame')) updateFrameLabels();
  renderLayers();
  updateInspector();
  pushHistory();
}
selName.addEventListener('focus', () => selName.select());
selName.addEventListener('change', commitRename);
selName.addEventListener('blur', commitRename);
selName.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); selName.blur(); }
  if (e.key === 'Escape') {
    selName.value = selected ? selected.dataset.name || '' : '';
    selName.blur();
  }
});

/* artboard background + device */
bgSwatches.addEventListener('click', e => {
  const b = e.target.closest('.sw');
  const fr = artboardOf(selected);
  if (!b || !fr) return;
  fr.style.backgroundColor = b.dataset.color;
  pushHistory(); syncArtboard();
});
bgHex.addEventListener('change', e => {
  const fr = artboardOf(selected);
  if (!fr) return;
  let v = e.target.value.trim();
  if (!v.startsWith('#')) v = '#' + v;
  if (!/^#[0-9a-fA-F]{6}$/.test(v)) { toast('颜色格式无效'); return; }
  fr.style.backgroundColor = v;
  bgChip.style.background = v;
  bgPicker.value = v;
  pinColor(v);
  pushHistory(); syncArtboard();
});
function applyDevice(key) {
  const d = DEVICES[key];
  const fr = artboardOf(selected);
  if (!d || !fr) return;
  lastDevice = key;
  fr.style.width = d.w + 'px';
  fr.style.height = d.h + 'px';
  updateFrameLabels();
  fit();
  select(fr);
  pushHistory();
  toast('已切换为' + d.name + '画板');
}
$$('.device-btn').forEach(b => b.addEventListener('click', () => applyDevice(b.dataset.device)));

/* native color pickers + borders */
fillPicker.addEventListener('input', e => {
  if (!selected) return;
  selected.style.backgroundColor = e.target.value;
  fillHex.value = e.target.value.toUpperCase();
  fillChip.style.background = e.target.value;
});
fillPicker.addEventListener('change', e => {
  if (!selected) return;
  selected.style.backgroundColor = e.target.value;
  fillHex.value = e.target.value.toUpperCase();
  fillChip.style.background = e.target.value;
  pinColor(e.target.value);
  pushHistory();
  syncArtboard();
});
bgPicker.addEventListener('input', e => {
  const fr = artboardOf(selected);
  if (!fr) return;
  fr.style.backgroundColor = e.target.value;
  bgHex.value = e.target.value.toUpperCase();
  bgChip.style.background = e.target.value;
});
bgPicker.addEventListener('change', e => {
  const fr = artboardOf(selected);
  if (fr) fr.style.backgroundColor = e.target.value;
  bgHex.value = e.target.value.toUpperCase();
  bgChip.style.background = e.target.value;
  pinColor(e.target.value);
  pushHistory();
  syncArtboard();
});
textPicker.addEventListener('input', e => {
  if (!selected) return;
  selected.style.color = e.target.value;
  textHex.value = e.target.value.toUpperCase();
  textChip.style.background = e.target.value;
});
textPicker.addEventListener('change', e => {
  if (!selected) return;
  selected.style.color = e.target.value;
  textHex.value = e.target.value.toUpperCase();
  textChip.style.background = e.target.value;
  pinColor(e.target.value);
  pushHistory();
});
textHex.addEventListener('change', e => {
  if (!selected) return;
  let v = e.target.value.trim();
  if (!v.startsWith('#')) v = '#' + v;
  if (!/^#[0-9a-fA-F]{6}$/.test(v)) { toast('颜色格式无效'); return; }
  selected.style.color = v;
  textChip.style.background = v;
  textPicker.value = v;
  pinColor(v);
  pushHistory();
});
function applyBorder() {
  if (!selected) return;
  let c = borderHex.value.trim().toUpperCase();
  if (!c.startsWith('#')) c = '#' + c;
  if (!/^#[0-9A-F]{6}$/.test(c)) c = '#E6E6E0';
  borderHex.value = c;
  borderChip.style.background = c;
  borderPicker.value = c;
  const w = Math.max(0, Math.min(12, +borderWidth.value || 0));
  borderWidth.value = w;
  $('#borderVal').textContent = w;
  selected.style.border = `${w}px ${borderStyle.value} ${c}`;
  updateOverlay();
}
borderWidth.addEventListener('input', applyBorder);
borderWidth.addEventListener('change', () => { applyBorder(); pushHistory(); });
borderStyle.addEventListener('change', () => { applyBorder(); pushHistory(); });
borderHex.addEventListener('change', () => { applyBorder(); pinColor(borderHex.value); pushHistory(); });
borderPicker.addEventListener('input', e => { borderHex.value = e.target.value.toUpperCase(); applyBorder(); });
borderPicker.addEventListener('change', e => { pinColor(e.target.value); pushHistory(); });

/* pin / unpin swatches */
[fillSwatches, textSwatches, bgSwatches].forEach(box => box.addEventListener('contextmenu', e => {
  const sw = e.target.closest('.sw.custom');
  if (!sw) return;
  e.preventDefault();
  customColors = customColors.filter(c => c !== sw.dataset.color);
  persistColors();
  renderSwatches();
  updateInspector();
  toast('已取消固定颜色');
}));

function updateFrameLabels() {
  $$('.frame-wrap').forEach(w => {
    const f = w.querySelector('.frame');
    const span = w.querySelector('.frame-label span');
    const em = w.querySelector('.frame-label em');
    if (span) span.textContent = f.dataset.name || '画板';
    if (em) em.textContent = `${f.offsetWidth} × ${f.offsetHeight}`;
  });
}

/* add / delete / duplicate / rename */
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
  prepareTree();
  renderLayers();
  pushHistory();
  fit();
  select(wrap.querySelector('.frame'));
  toast('已新建' + d.name + '画板');
}

function deleteSelected() {
  if (!selected) return;
  if (selected.classList.contains('frame')) {
    const wrap = selected.closest('.frame-wrap');
    wrap.remove();
    if (!$$('.frame').length) { addFrame('phone'); return; }
    pushHistory();
    renderLayers();
    fit();
    select($$('.frame')[0]);
    toast('已删除画板');
  } else {
    const fr = frameOf(selected);
    selected.remove();
    pushHistory();
    renderLayers();
    select(fr);
    toast('已删除图层');
  }
}

function renameSelected() {
  if (!selected) return;
  docRoot.classList.remove('hide-right');
  setTimeout(() => { selName.focus(); selName.select(); }, 30);
}

function duplicateSelected() {
  if (!selected) return;
  if (selected.classList.contains('frame')) {
    const wrap = selected.closest('.frame-wrap');
    const clone = wrap.cloneNode(true);
    clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    clone.querySelectorAll('[data-id]').forEach(n => n.removeAttribute('data-id'));
    clone.querySelectorAll('[data-sel]').forEach(n => n.removeAttribute('data-sel'));
    const nf = clone.querySelector('.frame');
    nf.id = 'f' + (++frameSeq);
    nf.dataset.id = nf.id;
    nf.dataset.name = (selected.dataset.name || '画板') + ' 副本';
    nf.setAttribute('data-sel', '');
    collapsed.add(nf.id);
    clone.querySelector('.frame-label span').textContent = nf.dataset.name;
    wrap.after(clone);
    prepareTree();
    updateFrameLabels();
    renderLayers();
    pushHistory();
    fit();
    select(nf);
    toast('已复制画板');
    return;
  }
  const data = serializeNode(selected);
  const parent = isContainer(selected.parentElement) ? selected.parentElement : (nearestContainer(selected.parentElement) || frameOf(selected));
  const ps = designSize(parent);
  const left = parent === selected.parentElement ? selected.offsetLeft + 24 : (ps.w - data.w) / 2;
  const top = parent === selected.parentElement ? selected.offsetTop + 24 : 40;
  insertSerialized(data, parent, left, top, data.name + ' 副本');
}

/* device popup */
$('#addFrameBtn').addEventListener('click', e => {
  e.stopPropagation();
  if (devicePop.classList.contains('hide')) {
    const r = $('#addFrameBtn').getBoundingClientRect();
    devicePop.classList.remove('hide');
    const pr = devicePop.getBoundingClientRect();
    devicePop.style.left = Math.min(r.left - 8, window.innerWidth - pr.width - 8) + 'px';
    devicePop.style.top = Math.min(r.bottom + 6, window.innerHeight - pr.height - 8) + 'px';
  } else devicePop.classList.add('hide');
});
$('#renameBtn').addEventListener('click', renameSelected);
$('#resetBtn').addEventListener('click', () => {
  if (!window.confirm('重置画布？当前画布内容会清空。')) return;
  try { localStorage.removeItem(SCENE_KEY); } catch (e) {}
  location.reload();
});
devicePop.addEventListener('click', e => {
  const item = e.target.closest('[data-device]');
  if (!item) return;
  devicePop.classList.add('hide');
  addFrame(item.dataset.device);
});
scene.addEventListener('click', e => {
  const lab = e.target.closest('.frame-label');
  if (lab) select(lab.parentElement.querySelector('.frame'));
});
scene.addEventListener('dblclick', e => {
  const lab = e.target.closest('.frame-label');
  if (lab) { select(lab.parentElement.querySelector('.frame')); renameSelected(); }
});

/* serialize / insert / copy */
function serializeNode(el) {
  const clone = el.cloneNode(true);
  clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  clone.querySelectorAll('[data-id]').forEach(n => n.removeAttribute('data-id'));
  clone.removeAttribute('id');
  clone.removeAttribute('data-id');
  clone.removeAttribute('data-sel');
  clone.removeAttribute('data-name');
  delete clone.dataset.tx;
  delete clone.dataset.ty;
  if (clone.style) {
    clone.style.position = 'relative';
    clone.style.left = 'auto';
    clone.style.top = 'auto';
    clone.style.right = 'auto';
    clone.style.bottom = 'auto';
    clone.style.transform = 'none';
    clone.style.margin = '0';
    clone.style.width = '100%';
    clone.style.height = '100%';
  }
  const fr = frameOf(el);
  let left = el.offsetLeft, top = el.offsetTop;
  if (fr) {
    const er = el.getBoundingClientRect(), frr = fr.getBoundingClientRect();
    left = (er.left - frr.left) / scale;
    top = (er.top - frr.top) / scale;
  }
  return { name: el.dataset.name || '图层', w: Math.round(el.offsetWidth), h: Math.round(el.offsetHeight), left: Math.round(left), top: Math.round(top), html: clone.outerHTML };
}

function insertSerialized(data, parent, left, top, name) {
  if (!parent) return null;
  ensurePositioned(parent);
  const ps = designSize(parent);
  const w = Math.max(8, data.w || 100), h = Math.max(8, data.h || 40);
  const x = Math.max(0, Math.min(ps.w - w, left));
  const y = Math.max(0, Math.min(ps.h - h, top));
  const el = document.createElement('div');
  el.className = 'el';
  el.id = 'el-' + (++elSeq);
  el.setAttribute('data-sel', '');
  el.dataset.id = el.id;
  el.dataset.name = name || data.name || '图层';
  el.dataset.removable = '1';
  el.style.cssText = `left:${Math.round(x)}px;top:${Math.round(y)}px;width:${w}px;height:${h}px`;
  el.innerHTML = data.html;
  parent.appendChild(el);
  let p = parent;
  while (p && p !== framesEl) { if (p.id) collapsed.delete(p.id); p = p.parentElement; }
  prepareTree();
  pushHistory();
  renderLayers();
  select(el);
  toast('已添加到「' + (parent.dataset.name || '画板') + '」');
  return el;
}

function copySelected() {
  if (!selected) { toast('未选中图层'); return; }
  if (selected.classList.contains('frame')) { toast('画板请用「创建副本」'); return; }
  clipboard = serializeNode(selected);
  clipboard.frame = frameOf(selected);
  clipboard.offset = 0;
  toast('已复制「' + clipboard.name + '」');
}
function pasteClipboard() {
  if (!clipboard) { toast('剪贴板为空'); return; }
  const safeFrame = clipboard.frame && document.contains(clipboard.frame) ? clipboard.frame : null;
  const parent = insertionTarget() || safeFrame || $$('.frame')[0];
  if (!parent) return;
  clipboard.offset += 24;
  let left, top;
  if (safeFrame === parent) { left = clipboard.left + clipboard.offset; top = clipboard.top + clipboard.offset; }
  else { const ps = designSize(parent); left = (ps.w - clipboard.w) / 2; top = 40 + clipboard.offset; }
  insertSerialized(clipboard, parent, left, top, clipboard.name);
  toast('已粘贴');
}
$('#copyBtn').addEventListener('click', copySelected);
$('#pasteBtn').addEventListener('click', pasteClipboard);
$('#dupeBtn').addEventListener('click', duplicateSelected);

/* prefabs */
function persistPrefabs() { try { localStorage.setItem(PREFAB_KEY, JSON.stringify(prefabs)); } catch (e) {} }
function saveSelectedPrefab() {
  if (!selected) { toast('未选中图层'); return; }
  if (selected.classList.contains('frame')) { toast('画板不能存为预制件'); return; }
  const data = serializeNode(selected);
  let base = data.name || '预制件', name = base, i = 2;
  while (prefabs.some(p => p.name === name)) name = base + ' ' + i++;
  prefabs.unshift({ id: 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, w: data.w, h: data.h, html: data.html });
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
    const pw = Math.max(1, p.w || 1), ph = Math.max(1, p.h || 1);
    const s = Math.min(88 / pw, 54 / ph, 1);
    return `<div class="prefab-card" data-prefab="${p.id}" draggable="true">
      <button class="prefab-del" data-del="${p.id}" title="删除预制件"><svg><use href="#i-x"/></svg></button>
      <div class="prefab-thumb"><div class="prefab-scale-wrap" style="width:${pw * s}px;height:${ph * s}px"><div class="prefab-scaled" style="width:${pw}px;height:${ph}px;transform:scale(${s})">${p.html}</div></div></div>
      <div class="prefab-meta"><span class="prefab-name">${escapeHtml(p.name)}</span><span class="prefab-size">${p.w} × ${p.h}</span></div>
    </div>`;
  }).join('');
}
$('#prefabBtn').addEventListener('click', saveSelectedPrefab);
$('#prefabGrid').addEventListener('dragstart', e => {
  const card = e.target.closest('.prefab-card');
  if (!card) return;
  e.dataTransfer.setData('text/plain', 'prefab:' + card.dataset.prefab);
  e.dataTransfer.effectAllowed = 'copy';
});
$('#prefabGrid').addEventListener('click', e => {
  const del = e.target.closest('.prefab-del');
  if (del) {
    e.stopPropagation();
    prefabs = prefabs.filter(p => p.id !== del.dataset.del);
    persistPrefabs(); renderPrefabs(); toast('已删除预制件');
    return;
  }
  const card = e.target.closest('.prefab-card');
  if (!card) return;
  const p = prefabs.find(x => x.id === card.dataset.prefab);
  if (!p) return;
  const parent = insertionTarget() || $$('.frame')[0];
  if (!parent) return;
  const ps = designSize(parent);
  insertSerialized(p, parent, (ps.w - p.w) / 2, 40, p.name);
});

/* insert elements */
function insertEl({ w, h, name, cls = '', html, x, y, parent }) {
  const target = parent || insertionTarget() || $$('.frame')[0];
  if (!target) return null;
  ensurePositioned(target);
  const ts = designSize(target);
  const id = 'el-' + (++elSeq);
  const maxX = Math.max(0, ts.w - w);
  const maxY = Math.max(0, ts.h - h);
  let left = x != null ? Math.round(x) : Math.round((ts.w - w) / 2);
  let top = y != null ? Math.round(y) : Math.round(40 + (elSeq % 6) * 22);
  left = Math.max(0, Math.min(maxX, left));
  top = Math.max(0, Math.min(maxY, top));
  const el = document.createElement('div');
  el.className = 'el ' + cls;
  el.id = id;
  el.setAttribute('data-sel', '');
  el.dataset.id = id;
  el.dataset.name = name;
  el.dataset.removable = '1';
  el.style.cssText = `left:${left}px;top:${top}px;width:${w}px;height:${h}px`;
  el.innerHTML = html;
  target.appendChild(el);
  let p = target;
  while (p && p !== framesEl) { if (p.id) collapsed.delete(p.id); p = p.parentElement; }
  prepareTree();
  pushHistory();
  renderLayers();
  select(el);
  toast('已添加到「' + (target.dataset.name || '画板') + '」');
  return el;
}

const COMPONENTS = [
  { name: '按钮', w: 140, h: 38, preview: '<span class="cp-btn">按钮</span>', html: '<button class="ui-btn primary" style="width:100%;height:100%">主要按钮</button>' },
  { name: '输入框', w: 240, h: 38, preview: '<span class="cp-input"></span>', html: '<div class="ui-field" style="height:100%;margin:0"><span>输入内容</span></div>' },
  { name: '标签', w: 96, h: 28, preview: '<span class="cp-tag">标签</span>', html: '<span class="ui-tag" style="width:100%;height:100%;justify-content:center">标签</span>' },
  { name: '卡片', w: 260, h: 120, preview: '<span class="cp-card"><i class="cp-line"></i><i class="cp-line short"></i></span>', html: '<div class="ui-card"><div class="uc-head"><span>卡片标题</span><svg><use href="#i-more-h"/></svg></div><p>支撑说明文字，保持一到两行。</p><div class="uc-foot"><span class="ui-tag sm">标签</span><span>12:24</span></div></div>' },
  { name: '导航栏', w: 320, h: 50, preview: '<span class="cp-nav"><i></i><i></i></span>', html: '<div class="ui-nav"><svg><use href="#i-arrow-left"/></svg><strong>页面标题</strong><svg><use href="#i-more-h"/></svg></div>' },
  { name: '搜索', w: 240, h: 36, preview: '<span class="cp-search"></span>', html: '<div class="ui-search"><svg><use href="#i-search"/></svg><span>搜索</span></div>' },
  { name: '头像组', w: 120, h: 36, preview: '<span class="cp-avatars"><i></i><i></i><i></i></span>', html: '<div class="ui-avatars"><span>安</span><span>林</span><span>M</span></div>' },
  { name: '开关', w: 56, h: 30, preview: '<span class="cp-switch"></span>', html: '<div class="uit-center"><span class="ui-switch on"><i></i></span></div>' },
  { name: '进度', w: 220, h: 24, preview: '<span class="cp-progress"></span>', html: '<div class="uit-center"><div class="progress" style="margin:0"><i style="width:62%"></i></div></div>' },
  { name: '图表', w: 260, h: 140, preview: '<span class="cp-chart"><i style="height:12px"></i><i style="height:22px"></i><i style="height:16px"></i><i style="height:28px"></i><i style="height:20px"></i></span>', html: '<div class="ui-card"><div class="uc-head"><span>数据概览</span><svg><use href="#i-more-h"/></svg></div><div class="chart" style="margin-top:8px"><i style="height:34%"></i><i class="on" style="height:58%"></i><i style="height:44%"></i><i class="on" style="height:76%"></i><i style="height:52%"></i><i style="height:64%"></i><i class="on" style="height:88%"></i></div></div>' },
  { name: '弹窗', w: 300, h: 172, preview: '<span class="cp-modal"></span>', html: '<div class="ui-modal"><strong>对话框标题</strong><p>用于确认关键操作，说明文字保持简短。</p><div class="um-foot"><button class="ui-btn">取消</button><button class="ui-btn primary">确认</button></div></div>' },
  { name: '图片', w: 220, h: 140, preview: '<span class="cp-img"></span>', html: '<div class="el-img" style="width:100%;height:100%"><svg><use href="#i-image"/></svg></div>' }
];
$('#compGrid').innerHTML = COMPONENTS.map((c, i) => `<button class="comp-card" data-comp="${i}" draggable="true"><span class="comp-prev">${c.preview}</span><span class="comp-name">${c.name}</span></button>`).join('');
$('#compGrid').addEventListener('dragstart', e => {
  const card = e.target.closest('.comp-card');
  if (!card) return;
  e.dataTransfer.setData('text/plain', 'comp:' + card.dataset.comp);
  e.dataTransfer.effectAllowed = 'copy';
});
$('#compGrid').addEventListener('click', e => {
  const card = e.target.closest('.comp-card');
  if (!card) return;
  const c = COMPONENTS[card.dataset.comp];
  insertEl({ w: c.w, h: c.h, name: c.name, html: c.html });
});

/* icons */
$('#iconSearch').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  let n = 0;
  $$('.icon-cell', grid).forEach(cell => { const hit = cell.dataset.icon.includes(q); cell.classList.toggle('hide', !hit); if (hit) n++; });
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
  e.dataTransfer.setData('text/plain', 'icon:' + cell.dataset.icon);
  e.dataTransfer.effectAllowed = 'copy';
});
framesEl.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('text/plain')) return;
  e.preventDefault();
  setDropTarget(containerAtPoint(e.clientX, e.clientY, null));
});
document.addEventListener('dragend', () => setDropTarget(null));
framesEl.addEventListener('drop', e => {
  e.preventDefault();
  setDropTarget(null);
  const data = e.dataTransfer.getData('text/plain');
  if (!data) return;
  const inFrame = $$('.frame').some(f => {
    const r = f.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  });
  if (!inFrame) return;
  if (data.startsWith('layer:')) {
    const el = document.getElementById(data.slice(6));
    const parent = containerAtPoint(e.clientX, e.clientY, el);
    if (el && parent) reparentElement(el, parent);
    return;
  }
  const parent = containerAtPoint(e.clientX, e.clientY, null) || $$('.frame')[0];
  if (!parent) return;
  const r = parent.getBoundingClientRect();
  const cx = (e.clientX - r.left) / scale;
  const cy = (e.clientY - r.top) / scale;
  if (data.startsWith('icon:')) {
    const name = data.slice(5);
    if (!ICONS[name]) return;
    insertEl({ w: 28, h: 28, name: '图标', cls: 'el-icon', html: `<svg><use href="#i-${name}"/></svg>`, x: cx - 14, y: cy - 14, parent });
  } else if (data.startsWith('comp:')) {
    const c = COMPONENTS[+data.slice(5)];
    if (!c) return;
    insertEl({ w: c.w, h: c.h, name: c.name, html: c.html, x: cx - c.w / 2, y: cy - c.h / 2, parent });
  } else if (data.startsWith('prefab:')) {
    const p = prefabs.find(x => x.id === data.slice(7));
    if (!p) return;
    insertSerialized(p, parent, cx - p.w / 2, cy - p.h / 2, p.name);
  }
});

/* context menu */
function hideCtx() { ctxMenu.classList.add('hide'); }
function hideDevicePop() { devicePop.classList.add('hide'); }
function showCtx(x, y, el) {
  select(el);
  const isFrame = el.classList.contains('frame');
  ctxMenu.querySelector('[data-act="copy"]').classList.toggle('disabled', isFrame);
  ctxMenu.querySelector('[data-act="prefab"]').classList.toggle('disabled', isFrame);
  ctxMenu.querySelector('[data-act="paste"]').classList.toggle('disabled', !clipboard);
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
ctxMenu.addEventListener('click', e => {
  const item = e.target.closest('.ctx-item');
  if (!item || item.classList.contains('disabled')) return;
  hideCtx();
  const act = item.dataset.act;
  if (act === 'copy') copySelected();
  if (act === 'paste') pasteClipboard();
  if (act === 'duplicate') duplicateSelected();
  if (act === 'rename') renameSelected();
  if (act === 'prefab') saveSelectedPrefab();
  if (act === 'delete') deleteSelected();
});
document.addEventListener('pointerdown', e => {
  if (!ctxMenu.classList.contains('hide') && !ctxMenu.contains(e.target)) hideCtx();
  if (!devicePop.classList.contains('hide') && !devicePop.contains(e.target) && !e.target.closest('#addFrameBtn')) hideDevicePop();
}, true);

/* tabs / tools */
function setTab(name) {
  $$('.seg-btn').forEach(b => b.classList.toggle('is-on', b.dataset.tab === name));
  $$('.tab-body').forEach(p => p.classList.toggle('hide', p.dataset.panel !== name));
}
$$('.seg-btn').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
function setTool(name) { $$('.tool[data-tool]').forEach(b => b.classList.toggle('is-active', b.dataset.tool === name)); }
$$('.tool[data-tool]').forEach(btn => {
  btn.addEventListener('click', () => {
    setTool(btn.dataset.tool);
    const t = btn.dataset.tool;
    if (t === 'select') return;
    if (t === 'frame') { addFrame(lastDevice); setTool('select'); }
    if (t === 'shape') { insertEl({ w: 120, h: 80, name: '矩形', cls: 'el-rect', html: '' }); setTool('select'); }
    if (t === 'text') { insertEl({ w: 160, h: 32, name: '文本', cls: 'el-text', html: '文本' }); setTool('select'); }
    if (t === 'image') { insertEl({ w: 220, h: 140, name: '图片', cls: 'el-img', html: '<svg><use href="#i-image"/></svg>' }); setTool('select'); }
    if (t === 'icon') setTab('icons');
    if (t === 'component') setTab('components');
  });
});

/* preview / export */
$('#previewBtn').addEventListener('click', () => {
  const on = docRoot.classList.toggle('preview');
  const btn = $('#previewBtn');
  btn.querySelector('span').textContent = on ? '退出' : '预览';
  btn.querySelector('use').setAttribute('href', on ? '#i-x' : '#i-eye');
  overlay.classList.add('hide');
  setTimeout(() => { fit(); if (!on) updateOverlay(); }, 40);
});
$('#exportBtn').addEventListener('click', async () => {
  const frame = artboardOf(selected) || $$('.frame')[0];
  if (!frame) return;
  try {
    const css = await fetch('styles.css').then(r => r.text());
    const clone = frame.cloneNode(true);
    clone.querySelectorAll('[data-sel]').forEach(n => n.removeAttribute('data-sel'));
    clone.querySelectorAll('[contenteditable]').forEach(n => { n.contentEditable = 'false'; n.removeAttribute('contenteditable'); });
    const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(frame.dataset.name)}</title><style>${css}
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
  } catch (e) { toast('导出失败'); }
});

/* init */
const initialFramesHTML = framesEl.innerHTML;
if (window.innerWidth <= 1280) docRoot.classList.add('hide-right');
$('#panelToggle').addEventListener('click', () => {
  docRoot.classList.toggle('hide-right');
  setTimeout(applyScale, 30);
});
try {
  const saved = localStorage.getItem(SCENE_KEY);
  if (saved) { framesEl.innerHTML = saved; syncSeq(); if (!$$('.frame').length) framesEl.innerHTML = initialFramesHTML; }
} catch (e) {}
renderPrefabs();
updateFrameLabels();
prepareTree();
collapseAllLayers();
renderLayers();
initialView();
select($$('.frame')[0]);
pushHistory();
window.addEventListener('resize', applyScale);
window.addEventListener('load', applyScale);


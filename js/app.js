import { getSession, login, logout, isValidUsername } from './auth.js';
import { loadBoxes, saveBoxes, newId, getApiKey, setApiKey } from './store.js';
import { intentToBox } from './llm.js';
import { validateBox } from './schema.js';
import { COLS, isFree, findFree, canvasRows } from './layout.js';
import { renderBody, startTicker } from './widgets.js';

const CELL = 150;
const GAP = 12;
const PITCH = CELL + GAP;

const $ = (id) => document.getElementById(id);
const el = {
  login: $('login'), loginForm: $('loginForm'), username: $('username'), loginError: $('loginError'),
  app: $('app'), whoami: $('whoami'), modeBadge: $('modeBadge'),
  canvas: $('canvas'), empty: $('empty'),
  preview: $('preview'), previewBox: $('previewBox'), previewTag: $('previewTag'), previewYes: $('previewYes'), previewNo: $('previewNo'),
  form: $('intentForm'), input: $('intentInput'), send: $('sendBtn'), mic: $('micBtn'),
  chip: $('targetChip'), chipText: $('targetText'), chipClear: $('targetClear'),
  settings: $('settings'), apiKey: $('apiKey'), toast: $('toast'),
};

const state = {
  user: null,
  boxes: [],
  targetId: null, // iyileştirilecek kutu
  pending: null,  // { action, box, targetId } — "Saklayayım mı?" bekleyen kutu
  busy: false,
};

/* ---------------- yardımcılar ---------------- */
let toastTimer;
function toast(msg, kind = 'info') {
  el.toast.textContent = msg;
  el.toast.className = kind;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, kind === 'error' ? 6000 : 3000);
}

function persist() {
  if (!saveBoxes(state.user, state.boxes)) toast('Kaydedilemedi: tarayıcı depolaması dolu ya da kapalı.', 'error');
}

const findBox = (id) => state.boxes.find((b) => b.id === id) || null;
const stripPlacement = ({ id, x, y, ...rest }) => rest;

/* ---------------- ekranlar ---------------- */
function showLogin() {
  el.app.hidden = true;
  el.login.hidden = false;
  el.username.focus();
}

function showApp() {
  el.login.hidden = true;
  el.app.hidden = false;
  el.whoami.textContent = state.user;
  state.boxes = loadBoxes(state.user);
  state.targetId = null;
  hidePreview();
  updateTargetChip();
  updateMode();
  renderCanvas();
}

function updateMode() {
  const on = Boolean(getApiKey());
  el.modeBadge.textContent = on ? 'Gemini' : 'Çevrimdışı mod';
  el.modeBadge.classList.toggle('on', on);
}

/* ---------------- tuval ---------------- */
function layoutBox(node, b) {
  node.style.left = `${b.x * PITCH}px`;
  node.style.top = `${b.y * PITCH}px`;
  node.style.width = `${b.w * PITCH - GAP}px`;
  node.style.height = `${b.h * PITCH - GAP}px`;
}

function fitCanvas() {
  const rows = Math.max(canvasRows(state.boxes) + 1, 3);
  el.canvas.style.height = `${rows * PITCH}px`;
  el.canvas.style.width = `${COLS * PITCH - GAP}px`;
  el.empty.hidden = state.boxes.length > 0;
}

function boxNode(b) {
  const node = document.createElement('article');
  node.className = `box type-${b.type}`;
  node.dataset.id = b.id;
  if (b.id === state.targetId) node.classList.add('targeted');

  const title = document.createElement('span');
  title.className = 'box-title';
  title.textContent = b.title;

  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'icon-btn';
  edit.title = 'İyileştir';
  edit.setAttribute('aria-label', `${b.title} kutusunu iyileştir`);
  edit.textContent = '✎';
  edit.addEventListener('click', () => setTarget(b.id));

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'icon-btn danger';
  del.title = 'Sil';
  del.setAttribute('aria-label', `${b.title} kutusunu sil`);
  del.textContent = '✕';
  del.addEventListener('click', () => removeBox(b.id));

  const head = document.createElement('header');
  head.className = 'box-head';
  head.append(title, edit, del);

  const body = document.createElement('div');
  body.className = 'box-body';
  body.append(renderBody(b, { interactive: true, onChange: persist }));

  const grip = document.createElement('div');
  grip.className = 'resize';
  grip.title = 'Boyutlandır';

  node.append(head, body, grip);
  layoutBox(node, b);
  attachDrag(node, head, b);
  attachResize(node, grip, b);
  return node;
}

function renderCanvas() {
  el.canvas.replaceChildren(...state.boxes.map(boxNode));
  fitCanvas();
}

function removeBox(id) {
  const b = findBox(id);
  if (!b) return;
  if (!window.confirm(`“${b.title}” kutusu silinsin mi?`)) return;
  state.boxes = state.boxes.filter((x) => x.id !== id);
  if (state.targetId === id) setTarget(null);
  persist();
  renderCanvas();
  toast('Kutu silindi.');
}

/* ---------------- sürükle & boyutlandır (Z5) ---------------- */
function attachDrag(node, handle, b) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, ox = node.offsetLeft, oy = node.offsetTop;
    node.classList.add('dragging');

    const move = (ev) => {
      node.style.left = `${Math.max(0, ox + ev.clientX - sx)}px`;
      node.style.top = `${Math.max(0, oy + ev.clientY - sy)}px`;
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      node.classList.remove('dragging');
      const gx = Math.min(Math.max(0, Math.round(node.offsetLeft / PITCH)), COLS - b.w);
      const gy = Math.max(0, Math.round(node.offsetTop / PITCH));
      const want = { x: gx, y: gy, w: b.w, h: b.h };
      const pos = isFree(state.boxes, want, b.id) ? { x: gx, y: gy } : findFree(state.boxes, want, b.id, { x: gx, y: gy });
      if (pos) { b.x = pos.x; b.y = pos.y; persist(); }
      layoutBox(node, b);
      fitCanvas();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

function attachResize(node, grip, b) {
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, sw = node.offsetWidth, sh = node.offsetHeight;
    node.classList.add('resizing');

    const calc = (ev) => ({
      w: Math.min(4, Math.max(1, Math.round((sw + ev.clientX - sx + GAP) / PITCH))),
      h: Math.min(3, Math.max(1, Math.round((sh + ev.clientY - sy + GAP) / PITCH))),
    });
    const move = (ev) => {
      node.style.width = `${Math.max(CELL, sw + ev.clientX - sx)}px`;
      node.style.height = `${Math.max(CELL, sh + ev.clientY - sy)}px`;
    };
    const up = (ev) => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      node.classList.remove('resizing');
      const { w, h } = calc(ev);
      if (isFree(state.boxes, { x: b.x, y: b.y, w, h }, b.id)) {
        b.w = w; b.h = h; persist();
        const body = node.querySelector('.box-body');
        body.replaceChildren(renderBody(b, { interactive: true, onChange: persist }));
      } else {
        toast('Büyütmek için orada yer yok.');
      }
      layoutBox(node, b);
      fitCanvas();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
}

/* ---------------- iyileştirilecek kutu seçimi (Z6) ---------------- */
function setTarget(id) {
  state.targetId = id;
  updateTargetChip();
  el.canvas.querySelectorAll('.box').forEach((n) => n.classList.toggle('targeted', n.dataset.id === id));
  if (id) {
    el.input.placeholder = 'Bu kutuya ne yapılsın? örn. “ilerleme çubuğu ekle”, “büyüt”';
    el.input.focus();
  } else {
    el.input.placeholder = 'Ne görmek istiyorsun? örn. “Tokyo saati”';
  }
}

function updateTargetChip() {
  const b = state.targetId ? findBox(state.targetId) : null;
  if (!b) state.targetId = null;
  el.chip.hidden = !b;
  if (b) el.chipText.textContent = `İyileştiriliyor: ${b.title}`;
}

/* ---------------- önizleme: "Saklayayım mı?" (Z4) ---------------- */
function showPreview(pending) {
  state.pending = pending;
  const isUpdate = pending.action === 'update' && pending.targetId && findBox(pending.targetId);
  el.previewTag.textContent = isUpdate ? 'Güncelleme önizlemesi' : 'Yeni kutu önizlemesi';
  el.previewBox.className = `box preview-box type-${pending.box.type}`;
  el.previewBox.style.width = `${pending.box.w * PITCH - GAP}px`;
  el.previewBox.style.height = `${pending.box.h * PITCH - GAP}px`;

  const head = document.createElement('header');
  head.className = 'box-head';
  const t = document.createElement('span');
  t.className = 'box-title';
  t.textContent = pending.box.title;
  head.append(t);
  const body = document.createElement('div');
  body.className = 'box-body';
  body.append(renderBody(pending.box, { interactive: false, offlineWeather: false }));
  el.previewBox.replaceChildren(head, body);

  el.preview.hidden = false;
  el.previewYes.focus();
}

function hidePreview() {
  state.pending = null;
  el.preview.hidden = true;
  el.previewBox.replaceChildren();
}

function acceptPreview() {
  const p = state.pending;
  if (!p) return;
  const existing = p.action === 'update' && p.targetId ? findBox(p.targetId) : null;

  if (existing) {
    // Yer yoksa en yakın boşluğa taşı; hiç yer yoksa eski boyutu koru.
    const want = { x: existing.x, y: existing.y, w: p.box.w, h: p.box.h };
    let pos = isFree(state.boxes, want, existing.id) ? { x: existing.x, y: existing.y } : findFree(state.boxes, want, existing.id, { x: existing.x, y: existing.y });
    const idx = state.boxes.indexOf(existing);
    state.boxes[idx] = { id: existing.id, x: pos.x, y: pos.y, ...p.box };
    toast('Kutu güncellendi.');
  } else {
    const pos = findFree(state.boxes, p.box);
    if (!pos) { toast('Tuvalde yer kalmadı.', 'error'); return; }
    const id = newId();
    state.boxes.push({ id, x: pos.x, y: pos.y, ...p.box });
    toast('Kutu tuvale sabitlendi.');
  }
  persist();
  hidePreview();
  setTarget(null);
  renderCanvas();
}

function rejectPreview() {
  if (!state.pending) return;
  hidePreview();
  toast('Tamam, kutu saklanmadı.');
}

/* ---------------- niyet gönderme (Z3) ---------------- */
function setBusy(on) {
  state.busy = on;
  el.send.disabled = on;
  el.send.textContent = on ? 'Düşünüyor…' : 'Ekle';
  el.input.disabled = on;
}

async function onSubmit(e) {
  e.preventDefault();
  const text = el.input.value.trim();
  if (!text || state.busy) return;
  setBusy(true);
  try {
    const target = state.targetId ? findBox(state.targetId) : null;
    const res = await intentToBox({
      text,
      current: target ? stripPlacement(target) : null,
      apiKey: getApiKey(),
    });
    // Model "update" dedi ama hedef yoksa yeni kutu say; "create" dediyse yeni kutu.
    const action = res.action === 'update' && target ? 'update' : 'create';
    showPreview({ action, box: res.box, targetId: action === 'update' ? target.id : null });
    el.input.value = '';
  } catch (err) {
    console.error(err);
    toast(err?.userMessage || 'Beklenmeyen bir hata oluştu. Tekrar dene.', 'error');
  } finally {
    setBusy(false);
    el.input.focus();
  }
}

/* ---------------- ses (isteğe bağlı artı) ---------------- */
function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  el.mic.hidden = false;
  let rec = null;
  el.mic.addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = 'tr-TR';
    rec.interimResults = false;
    rec.onresult = (ev) => { el.input.value = ev.results[0][0].transcript; };
    rec.onerror = () => toast('Ses algılanamadı. Mikrofon iznini kontrol et.', 'error');
    rec.onend = () => { rec = null; el.mic.classList.remove('rec'); if (el.input.value.trim()) el.form.requestSubmit(); };
    el.mic.classList.add('rec');
    try { rec.start(); } catch { rec = null; el.mic.classList.remove('rec'); }
  });
}

/* ---------------- olaylar ---------------- */
el.loginForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = el.username.value.trim();
  if (!isValidUsername(name)) {
    el.loginError.textContent = 'Kullanıcı adı 2-24 karakter olmalı (harf, rakam, _ . -).';
    el.loginError.hidden = false;
    return;
  }
  el.loginError.hidden = true;
  const u = login(name);
  if (!u) {
    el.loginError.textContent = 'Oturum açılamadı: tarayıcı depolaması kapalı olabilir.';
    el.loginError.hidden = false;
    return;
  }
  state.user = u;
  showApp();
});

$('logoutBtn').addEventListener('click', () => {
  logout();
  state.user = null;
  el.username.value = '';
  showLogin();
});

el.form.addEventListener('submit', onSubmit);
el.previewYes.addEventListener('click', acceptPreview);
el.previewNo.addEventListener('click', rejectPreview);
el.chipClear.addEventListener('click', () => setTarget(null));
document.querySelectorAll('[data-example]').forEach((b) =>
  b.addEventListener('click', () => { el.input.value = b.dataset.example; el.input.focus(); }));

$('settingsBtn').addEventListener('click', () => { el.apiKey.value = getApiKey(); el.settings.showModal(); });
$('settingsClose').addEventListener('click', () => el.settings.close());
$('keyClear').addEventListener('click', () => { setApiKey(''); el.apiKey.value = ''; updateMode(); toast('Anahtar silindi.'); });
$('settingsForm').addEventListener('submit', () => {
  setApiKey(el.apiKey.value.trim());
  updateMode();
  toast(el.apiKey.value.trim() ? 'Anahtar kaydedildi.' : 'Çevrimdışı moddasın.');
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.pending) rejectPreview();
});

// Beklenmeyen hatalar sayfayı beyaz ekrana çevirmesin (Z9)
window.addEventListener('unhandledrejection', (e) => {
  console.error(e.reason);
  toast('Bir şeyler ters gitti. Sayfayı yenilemen gerekebilir.', 'error');
});

/* ---------------- başlangıç ---------------- */
setupMic();
startTicker();
const session = getSession();
if (session) {
  state.user = session;
  showApp();
} else {
  showLogin();
}

// Testler / ekran görüntüleri için küçük bir kanca (yalnızca okuma)
window.__canvasState = () => JSON.parse(JSON.stringify(state.boxes));
void validateBox;
